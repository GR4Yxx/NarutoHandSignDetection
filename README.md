# Naruto Jutsu Detector

Real-time Naruto hand sign recognition running on a Jetson Nano. Perform hand signs in front of a camera and trigger Three.js jutsu effects (Rasengan, Chidori, Fireball) in a browser overlay.

## How it works

- **MediaPipe** detects hand landmarks from the camera feed
- A **PyTorch MLP** classifies the landmarks into one of 12 Naruto hand signs
- Signs are matched against jutsu **sequences** (e.g. Boar → Ram = Rasengan)
- The Nano streams the camera feed via MJPEG and sends hand/effect data over WebSocket
- A browser page renders the live feed with Three.js particle effects overlaid

## Project structure

```
naruto/
  nano/        ← runs on Jetson Nano
  trainer/     ← runs on PC to train the model
```

---

## Nano setup

### Requirements

- Jetson Nano with JetPack
- Python 3.8+
- USB or CSI camera

### Install dependencies

```bash
cd nano
pip install -r requirements.txt
```

> **Note:** On Jetson hardware, install the mediapipe Jetson wheel instead of the standard pip package.
> Standard `mediapipe` from pip works for x86 dev/testing.

### Add model files

Place these files in `nano/models/`:

| File | Source |
|------|--------|
| `hand_sign_model.pth` | Output of `trainer/train.py` |
| `label_encoder.pkl` | Output of `trainer/train.py` |
| `model_info.pkl` | Output of `trainer/train.py` |
| `hand_landmarker.task` | Auto-downloaded on first run |

### Configure

Edit `nano/config.py`:

```python
NANO_IP = '192.168.0.49'   # your Nano's IP address
CAMERA_INDEX = 0           # camera device index
```

### Run

```bash
cd nano
python main.py
```

Then open `http://<NANO_IP>:5001` in a browser on the same network.

The video stream runs separately on port `5002` — the main page fetches it automatically.

---

## Trainer setup (PC)

Used to extract hand landmarks from the dataset and train the classifier.

### Requirements

- Python 3.8+
- CUDA GPU recommended for training (falls back to CPU)

### Install dependencies

```bash
cd trainer
pip install -r requirements.txt
```

### Dataset

Place the Roboflow dataset images in `trainer/dataset/train/`.
Images must be named `<sign>_<anything>.jpg` (e.g. `ram_001.jpg`).

Supported signs: `bird`, `boar`, `dog`, `dragon`, `hare`, `horse`, `monkey`, `ox`, `ram`, `rat`, `snake`, `tiger`

### Step 1 — Extract landmarks

```bash
cd trainer
python extract_landmarks.py
```

Outputs `landmark_data.csv` — 63 MediaPipe landmark coordinates per image row.
`hand_landmarker.task` is auto-downloaded if not present.

### Step 2 — Train

```bash
python train.py
```

Outputs three files in the current directory:

- `hand_sign_model.pth`
- `label_encoder.pkl`
- `model_info.pkl`

Copy these to `nano/models/` to deploy.

---

## Jutsu sequences

| Jutsu | Sequence |
|-------|----------|
| Rasengan | Boar → Ram |
| Chidori | Snake → Horse |
| Fireball | Dragon → Horse → Tiger |

Each sign must be held for 2 confirmed frames. You have 10 seconds between signs in a sequence. Effects persist for 20 seconds after activation.

---

## Tuning

All parameters are in `nano/config.py`:

| Parameter | Default | Description |
|-----------|---------|-------------|
| `MIN_CLASSIFICATION_CONFIDENCE` | 0.45 | Minimum confidence to register a sign |
| `MIN_DISPLAY_CONFIDENCE` | 0.30 | Minimum confidence to show sign label in UI |
| `SEQUENCE_HOLD_FRAMES` | 2 | Frames a sign must be held to count |
| `SEQUENCE_TIMEOUT` | 10.0 s | Time allowed between signs in a sequence |
| `STICKY_SECONDS` | 20.0 s | How long an effect stays active |
| `PREDICTION_BUFFER_SIZE` | 12 | Rolling vote window for sign smoothing |
