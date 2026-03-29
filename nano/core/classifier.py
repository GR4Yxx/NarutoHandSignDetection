import torch
import torch.nn as nn
import pickle
from collections import deque
import sys
import os
sys.path.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from config import (
    CLASSIFIER_MODEL_PATH,
    LABEL_ENCODER_PATH,
    MODEL_INFO_PATH,
    PREDICTION_BUFFER_SIZE
)

def _build_model(input_size, num_classes):
    return nn.Sequential(
        nn.Linear(input_size, 256),
        nn.BatchNorm1d(256),
        nn.ReLU(),
        nn.Dropout(0.3),
        nn.Linear(256, 128),
        nn.BatchNorm1d(128),
        nn.ReLU(),
        nn.Dropout(0.3),
        nn.Linear(128, 64),
        nn.ReLU(),
        nn.Linear(64, num_classes)
    )

def load_classifier():
    with open(LABEL_ENCODER_PATH, 'rb') as f:
        le = pickle.load(f)
    with open(MODEL_INFO_PATH, 'rb') as f:
        model_info = pickle.load(f)

    model = _build_model(model_info['input_size'], model_info['num_classes'])

    state_dict = torch.load(
        CLASSIFIER_MODEL_PATH,
        map_location=torch.device('cpu')
    )

    new_state_dict = {}
    for k, v in state_dict.items():
        new_key = k.replace('net.', '') if k.startswith('net.') else k
        new_state_dict[new_key] = v

    model.load_state_dict(new_state_dict)
    model.eval()
    print("Classifier loaded.")
    return model, le, model_info

class SignPredictor:
    def __init__(self, model, le):
        self.model = model
        self.le = le
        self.buffer = deque(maxlen=PREDICTION_BUFFER_SIZE)

    def predict(self, hand_landmarks):
        row = []
        for lm in hand_landmarks:
            row += [lm.x, lm.y, lm.z]

        input_tensor = torch.FloatTensor([row])
        with torch.no_grad():
            output = self.model(input_tensor)
            probs = torch.softmax(output, dim=1)
            conf, pred = probs.max(dim=1)
            raw_sign = self.le.classes_[pred.item()]
            raw_conf = conf.item()

        self.buffer.append((raw_sign, raw_conf))

        # Majority vote: pick the class that appears most often in the buffer,
        # using summed confidence as a tiebreaker.
        vote_counts = {}
        vote_conf = {}
        for s, c in self.buffer:
            vote_counts[s] = vote_counts.get(s, 0) + 1
            vote_conf[s] = vote_conf.get(s, 0.0) + c

        best_sign = max(vote_counts, key=lambda s: (vote_counts[s], vote_conf[s]))
        best_conf = vote_conf[best_sign] / len(self.buffer)

        return best_sign, best_conf

    def reset(self):
        self.buffer.clear()