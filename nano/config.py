import os

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
MODELS_DIR = os.path.join(BASE_DIR, 'models')

# camera
CAMERA_INDEX = 0
FRAME_WIDTH = 480
FRAME_HEIGHT = 360
FPS = 30
BUFFER_SIZE = 1

# streaming
JPEG_QUALITY = 60
STREAM_PORT = 5001
NANO_IP = '192.168.0.49'   # change this to your Nano's IP address

# model paths
HAND_MODEL_PATH = os.path.join(MODELS_DIR, 'hand_landmarker.task')
CLASSIFIER_MODEL_PATH = os.path.join(MODELS_DIR, 'hand_sign_model.pth')
LABEL_ENCODER_PATH = os.path.join(MODELS_DIR, 'label_encoder.pkl')
MODEL_INFO_PATH = os.path.join(MODELS_DIR, 'model_info.pkl')

# detection
MIN_HAND_CONFIDENCE = 0.7
MIN_TRACKING_CONFIDENCE = 0.7
MIN_CLASSIFICATION_CONFIDENCE = 0.45
MIN_DISPLAY_CONFIDENCE = 0.30
PREDICTION_BUFFER_SIZE = 12

# effects
STICKY_SECONDS = 20.0

# how long (seconds) you have to perform the next sign in a sequence
SEQUENCE_TIMEOUT = 10.0

# how many consecutive confirmed frames a sign must be held before it counts
SEQUENCE_HOLD_FRAMES = 2

# jutsu sequences: list of signs in order → effect name
# (ox, rat, bird excluded due to lower detection reliability)
JUTSU_SEQUENCES = {
    'rasengan': ['boar', 'ram'],
    'chidori':  ['snake', 'horse'],
    'fireball': ['dragon', 'horse', 'tiger'],
}

# sign to effect mapping (kept for reference / single-sign fallback removed)
EFFECT_MAP = {
    'ram': 'rasengan',
    'horse': 'chidori',
    'tiger': 'fireball'
}