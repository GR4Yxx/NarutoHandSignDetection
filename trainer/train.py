import torch
import torch.nn as nn
import pandas as pd
import numpy as np
from sklearn.model_selection import train_test_split
from sklearn.preprocessing import LabelEncoder
import pickle

device = torch.device('cuda' if torch.cuda.is_available() else 'cpu')
print(f"Training on: {device}")

# load data
df = pd.read_csv('landmark_data.csv')
print(f"Dataset: {len(df)} samples")
print(f"Signs: {df['label'].value_counts().to_dict()}")

X = df.drop('label', axis=1).values.astype(np.float32)
y = df['label'].values

# encode labels
le = LabelEncoder()
y_encoded = le.fit_transform(y)
print(f"Classes: {list(le.classes_)}")

# split
X_train, X_test, y_train, y_test = train_test_split(
    X, y_encoded, test_size=0.2, random_state=42, stratify=y_encoded
)

# tensors
X_train = torch.FloatTensor(X_train).to(device)
X_test = torch.FloatTensor(X_test).to(device)
y_train = torch.LongTensor(y_train).to(device)
y_test = torch.LongTensor(y_test).to(device)

# model
class HandSignClassifier(nn.Module):
    def __init__(self, input_size, num_classes):
        super().__init__()
        self.net = nn.Sequential(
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

    def forward(self, x):
        return self.net(x)

model = HandSignClassifier(X_train.shape[1], len(le.classes_)).to(device)
optimizer = torch.optim.Adam(model.parameters(), lr=0.001)
criterion = nn.CrossEntropyLoss()
scheduler = torch.optim.lr_scheduler.StepLR(optimizer, step_size=20, gamma=0.5)

# train
EPOCHS = 100
best_acc = 0

for epoch in range(EPOCHS):
    model.train()
    optimizer.zero_grad()
    out = model(X_train)
    loss = criterion(out, y_train)
    loss.backward()
    optimizer.step()
    scheduler.step()

    if (epoch + 1) % 10 == 0:
        model.eval()
        with torch.no_grad():
            test_out = model(X_test)
            pred = test_out.argmax(dim=1)
            acc = (pred == y_test).float().mean().item()
            if acc > best_acc:
                best_acc = acc
                torch.save(model.state_dict(), 'best_model.pth')
        print(f"Epoch {epoch+1}/{EPOCHS} | Loss: {loss.item():.4f} | Acc: {acc*100:.1f}%")

print(f"\nBest accuracy: {best_acc*100:.1f}%")

# save everything needed for inference
torch.save(model.state_dict(), 'hand_sign_model.pth')
with open('label_encoder.pkl', 'wb') as f:
    pickle.dump(le, f)

model_info = {
    'input_size': X_train.shape[1],
    'num_classes': len(le.classes_),
    'classes': list(le.classes_)
}
with open('model_info.pkl', 'wb') as f:
    pickle.dump(model_info, f)

print("Saved: hand_sign_model.pth, label_encoder.pkl, model_info.pkl")
print("Done!")