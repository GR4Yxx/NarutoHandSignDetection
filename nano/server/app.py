from flask import Flask, Response, render_template, send_from_directory
from flask_sock import Sock
import time
import json
import os
import threading
import sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

app = Flask(__name__, template_folder='templates')
sock = Sock(app)

# separate app just for the video stream
stream_app = Flask('stream')

frame_generator = None
hand_data = {
    'x': 0.5,
    'y': 0.5,
    'sign': None,
    'confidence': 0.0,
    'effect': None,
    'seq_progress': {},
    'hand_mode': 'none'
}
hand_data_lock = threading.Lock()

def set_frame_generator(gen):
    global frame_generator
    frame_generator = gen

def update_hand_data(x, y, sign, confidence, effect, hand_mode='none'):
    with hand_data_lock:
        hand_data['x'] = x
        hand_data['y'] = y
        hand_data['sign'] = sign
        hand_data['confidence'] = confidence
        hand_data['effect'] = effect
        hand_data['hand_mode'] = hand_mode

def update_sequence_progress(progress):
    with hand_data_lock:
        hand_data['seq_progress'] = progress

@app.route('/')
def index():
    from config import NANO_IP
    stream_url = f'http://{NANO_IP}:5002/video'
    return render_template('index.html', stream_url=stream_url)

@app.route('/effects/<path:filename>')
def effects(filename):
    effects_dir = os.path.join(os.path.dirname(__file__), 'templates', 'effects')
    return send_from_directory(effects_dir, filename)

@app.route('/styles.css')
def styles():
    return send_from_directory(
        os.path.join(os.path.dirname(__file__), 'templates'),
        'styles.css',
        mimetype='text/css'
    )

@app.route('/signs/<path:filename>')
def signs(filename):
    signs_dir = os.path.join(os.path.dirname(__file__), 'templates', 'signs')
    return send_from_directory(signs_dir, filename)

@sock.route('/ws')
def websocket(ws):
    while True:
        with hand_data_lock:
            snapshot = dict(hand_data)
        ws.send(json.dumps(snapshot))
        time.sleep(0.033)

# ── Video stream on separate port ────────────────────────────
@stream_app.route('/video')
def video():
    return Response(
        _generate(),
        mimetype='multipart/x-mixed-replace; boundary=frame'
    )

def _generate():
    while True:
        if frame_generator:
            frame = frame_generator()
            if frame:
                yield (b'--frame\r\n'
                       b'Content-Type: image/jpeg\r\n\r\n' +
                       frame + b'\r\n')

def start_stream_server():
    stream_app.run(host='0.0.0.0', port=5002, threaded=True)