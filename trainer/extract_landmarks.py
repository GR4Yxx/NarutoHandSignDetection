import cv2
import mediapipe as mp
from mediapipe.tasks import python
from mediapipe.tasks.python import vision
import csv
import os
import glob
import urllib.request

# download the hand landmarker model if not present
MODEL_PATH = 'hand_landmarker.task'
if not os.path.exists(MODEL_PATH):
    print("Downloading hand landmarker model...")
    urllib.request.urlretrieve(
        'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/latest/hand_landmarker.task',
        MODEL_PATH
    )
    print("Downloaded.")

DATASET_PATH = r'dataset\train'
OUTPUT_FILE = 'landmark_data.csv'

SIGNS = ['bird','boar','dog','dragon','hare',
         'horse','monkey','ox','ram','rat','snake','tiger']

# setup detector
base_options = python.BaseOptions(model_asset_path=MODEL_PATH)
options = vision.HandLandmarkerOptions(
    base_options=base_options,
    num_hands=1,
    min_hand_detection_confidence=0.5,
    min_hand_presence_confidence=0.5,
    min_tracking_confidence=0.5
)
detector = vision.HandLandmarker.create_from_options(options)

image_files = glob.glob(os.path.join(DATASET_PATH, '*.jpg'))
print(f"Found {len(image_files)} images")

processed = 0
skipped = 0

with open(OUTPUT_FILE, 'w', newline='') as f:
    writer = csv.writer(f)
    header = []
    for i in range(21):
        header += [f'x{i}', f'y{i}', f'z{i}']
    header.append('label')
    writer.writerow(header)

    for img_path in image_files:
        filename = os.path.basename(img_path)
        label = filename.split('_')[0]

        if label not in SIGNS:
            skipped += 1
            continue

        img = cv2.imread(img_path)
        if img is None:
            skipped += 1
            continue

        rgb = cv2.cvtColor(img, cv2.COLOR_BGR2RGB)
        mp_image = mp.Image(
            image_format=mp.ImageFormat.SRGB,
            data=rgb
        )

        result = detector.detect(mp_image)

        if result.hand_landmarks:
            hand = result.hand_landmarks[0]
            row = []
            for lm in hand:
                row += [lm.x, lm.y, lm.z]
            row.append(label)
            writer.writerow(row)
            processed += 1
        else:
            skipped += 1

        if processed % 100 == 0 and processed > 0:
            print(f"Processed: {processed} | Skipped: {skipped}")

print(f"\nDone! {processed} landmarks extracted → {OUTPUT_FILE}")
print(f"Skipped {skipped} images (no hand detected)")