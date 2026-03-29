import cv2
import mediapipe as mp
from mediapipe.tasks import python
from mediapipe.tasks.python import vision
import threading
import time
import numpy as np
import urllib.request
import os

from config import (
    CAMERA_INDEX, FRAME_WIDTH, FRAME_HEIGHT, FPS, BUFFER_SIZE,
    JPEG_QUALITY, STREAM_PORT, NANO_IP,
    HAND_MODEL_PATH,
    MIN_HAND_CONFIDENCE, MIN_TRACKING_CONFIDENCE,
    MIN_CLASSIFICATION_CONFIDENCE, MIN_DISPLAY_CONFIDENCE,
    STICKY_SECONDS, EFFECT_MAP, JUTSU_SEQUENCES, SEQUENCE_TIMEOUT,
    SEQUENCE_HOLD_FRAMES
)
from core.classifier import load_classifier, SignPredictor
from server.app import app, set_frame_generator, update_hand_data, update_sequence_progress

def is_open_palm(hand):
    """True if at least 3 of 4 fingers are extended (tip y < MCP y in image coords)."""
    tips = [8, 12, 16, 20]
    mcps = [5,  9, 13, 17]
    extended = sum(hand[t].y < hand[m].y for t, m in zip(tips, mcps))
    return extended >= 3

def palm_center(hand):
    """Normalized (x, y) of the palm center."""
    idxs = [0, 5, 9, 13, 17]
    x = sum(hand[i].x for i in idxs) / len(idxs)
    y = sum(hand[i].y for i in idxs) / len(idxs)
    return x, y

if not os.path.exists(HAND_MODEL_PATH):
    print("Downloading hand landmarker model...")
    urllib.request.urlretrieve(
        'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/latest/hand_landmarker.task',
        HAND_MODEL_PATH
    )

print("Loading models...")
model, le, model_info = load_classifier()
predictor = SignPredictor(model, le)

base_options = python.BaseOptions(model_asset_path=HAND_MODEL_PATH)
options = vision.HandLandmarkerOptions(
    base_options=base_options,
    num_hands=2,
    min_hand_detection_confidence=MIN_HAND_CONFIDENCE,
    min_hand_presence_confidence=MIN_HAND_CONFIDENCE,
    min_tracking_confidence=MIN_TRACKING_CONFIDENCE
)
detector = vision.HandLandmarker.create_from_options(options)
print("Hand detector loaded.")

latest_frame = None
frame_lock = threading.Lock()
frame_event = threading.Event()

# latest small RGB frame for ML thread to consume
ml_frame = None
ml_frame_lock = threading.Lock()
ml_frame_event = threading.Event()

def get_latest_frame():
    # block until a genuinely new frame is ready, then return immediately
    frame_event.wait(timeout=0.1)
    frame_event.clear()
    with frame_lock:
        return latest_frame

set_frame_generator(get_latest_frame)

def ml_thread():
    """Runs MediaPipe + classifier independently so cap.read() never blocks on inference."""
    effect_end_times = {effect: 0 for effect in set(JUTSU_SEQUENCES.keys())}

    seq_progress = {jutsu: 0 for jutsu in JUTSU_SEQUENCES}
    seq_last_advance = {jutsu: 0.0 for jutsu in JUTSU_SEQUENCES}
    seq_complete_time = {jutsu: 0.0 for jutsu in JUTSU_SEQUENCES}
    hold_sign = None
    hold_count = 0
    last_registered_sign = None

    # hand lock state — label is 'Left' or 'Right' from MediaPipe handedness
    locked_hand_label = None

    SEQ_COMPLETE_DISPLAY = 1.5  # seconds to show all steps lit before resetting

    while True:
        ml_frame_event.wait(timeout=0.1)
        ml_frame_event.clear()

        with ml_frame_lock:
            small = ml_frame

        if small is None:
            continue

        rgb = cv2.cvtColor(small, cv2.COLOR_BGR2RGB)
        mp_image = mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb)
        last_result = detector.detect(mp_image)

        now = time.time()

        # ── Hand position / lock logic ────────────────────────────────
        norm_x, norm_y = 0.5, 0.5
        hand_mode = 'none'
        hand = None  # hand used for sign classification

        if last_result and last_result.hand_landmarks:
            # build list of (label, landmarks) pairs using MediaPipe handedness
            hand_pairs = []
            for idx, lm in enumerate(last_result.hand_landmarks):
                label = last_result.handedness[idx][0].category_name if last_result.handedness else str(idx)
                hand_pairs.append((label, lm))

            open_hands = [(label, lm) for label, lm in hand_pairs if is_open_palm(lm)]

            if len(open_hands) == 2:
                # dual mode — midpoint of both palms
                cx0, cy0 = palm_center(open_hands[0][1])
                cx1, cy1 = palm_center(open_hands[1][1])
                norm_x = (cx0 + cx1) / 2
                norm_y = (cy0 + cy1) / 2
                hand_mode = 'dual'
                locked_hand_label = None  # no single lock in dual mode
                # use whichever hand was locked (or first) for sign classification
                hand = open_hands[0][1]

            elif len(open_hands) == 1:
                label, lm = open_hands[0]
                # lock onto this hand if nothing locked yet
                if locked_hand_label is None:
                    locked_hand_label = label
                # only use the locked hand; ignore the other
                if label == locked_hand_label:
                    norm_x, norm_y = palm_center(lm)
                    hand_mode = 'single'
                    hand = lm
                else:
                    # locked hand is not open — release lock, use this open hand
                    locked_hand_label = label
                    norm_x, norm_y = palm_center(lm)
                    hand_mode = 'single'
                    hand = lm

            else:
                # no open palms — check if locked hand is still visible but closed
                locked_visible = False
                for label, lm in hand_pairs:
                    if label == locked_hand_label:
                        locked_visible = True
                        norm_x, norm_y = palm_center(lm)
                        hand_mode = 'single'
                        hand = lm
                        break
                if not locked_visible:
                    locked_hand_label = None
                    hand_mode = 'none'

        if hand is None:
            # no usable hand — but keep broadcasting active effect if timer still running
            hold_sign = None
            hold_count = 0
            last_registered_sign = None
            active_effect = max(
                (effect for effect, end_t in effect_end_times.items() if now < end_t),
                key=lambda e: effect_end_times[e],
                default=None
            )
            update_hand_data(0.5, 0.5, None, 0.0, active_effect, 'none')
            continue

        current_sign, current_conf = predictor.predict(hand)
        confirmed = current_conf > MIN_CLASSIFICATION_CONFIDENCE

        for jutsu in JUTSU_SEQUENCES:
            steps = JUTSU_SEQUENCES[jutsu]
            if seq_progress[jutsu] == len(steps) and (now - seq_complete_time[jutsu]) > SEQ_COMPLETE_DISPLAY:
                seq_progress[jutsu] = 0
            elif 0 < seq_progress[jutsu] < len(steps) and (now - seq_last_advance[jutsu]) > SEQUENCE_TIMEOUT:
                seq_progress[jutsu] = 0

        if confirmed:
            if current_sign == hold_sign:
                hold_count += 1
            else:
                hold_sign = current_sign
                hold_count = 1
                if current_sign != last_registered_sign:
                    last_registered_sign = None
        else:
            hold_count = 0

        if (confirmed
                and hold_count >= SEQUENCE_HOLD_FRAMES
                and current_sign != last_registered_sign):
            last_registered_sign = current_sign
            hold_count = 0
            for jutsu, steps in JUTSU_SEQUENCES.items():
                idx = seq_progress[jutsu]
                if seq_progress[jutsu] == len(steps):
                    continue
                if current_sign == steps[idx]:
                    seq_progress[jutsu] += 1
                    seq_last_advance[jutsu] = now
                    if seq_progress[jutsu] == len(steps):
                        effect_end_times[jutsu] = now + STICKY_SECONDS
                        seq_complete_time[jutsu] = now
                        last_registered_sign = None
                elif current_sign == steps[0] and idx > 0:
                    seq_progress[jutsu] = 1
                    seq_last_advance[jutsu] = now

        active_effect = max(
            (effect for effect, end_t in effect_end_times.items() if now < end_t),
            key=lambda e: effect_end_times[e],
            default=None
        )

        display_sign = current_sign if current_conf > MIN_DISPLAY_CONFIDENCE else None

        update_sequence_progress({jutsu: seq_progress[jutsu] for jutsu in JUTSU_SEQUENCES})
        update_hand_data(norm_x, norm_y, display_sign, current_conf, active_effect, hand_mode)

def camera_thread():
    global latest_frame, ml_frame
    cap = cv2.VideoCapture(CAMERA_INDEX)
    cap.set(cv2.CAP_PROP_FRAME_WIDTH, FRAME_WIDTH)
    cap.set(cv2.CAP_PROP_FRAME_HEIGHT, FRAME_HEIGHT)
    cap.set(cv2.CAP_PROP_FPS, FPS)
    cap.set(cv2.CAP_PROP_BUFFERSIZE, BUFFER_SIZE)

    frame_idx = 0

    while True:
        ret, frame = cap.read()
        if not ret:
            continue

        frame = cv2.flip(frame, 1)

        # feed every frame to the ML thread at full capture resolution
        with ml_frame_lock:
            ml_frame = frame.copy()
        ml_frame_event.set()

        _, buffer = cv2.imencode('.jpg', frame, [cv2.IMWRITE_JPEG_QUALITY, JPEG_QUALITY])
        with frame_lock:
            latest_frame = buffer.tobytes()
        frame_event.set()

        frame_idx += 1

threading.Thread(target=camera_thread, daemon=True).start()
threading.Thread(target=ml_thread, daemon=True).start()
time.sleep(3)

if __name__ == '__main__':
    from server.app import start_stream_server
    threading.Thread(target=start_stream_server, daemon=True).start()
    print(f"Starting server on http://{NANO_IP}:{STREAM_PORT}")
    app.run(host='0.0.0.0', port=STREAM_PORT, threaded=True)