"""Run from backend with onnx 1.18.0, onnxruntime 1.23.2 and local torch."""
import sys, json, hashlib
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import torch
import numpy as np
import onnxruntime as ort
from app.providers.cloudie_intensity import CloudieService, INPUT_SIZE, CLOUDIE_CHECKPOINT

service = CloudieService()
assert service.available, service._load_error
model = service._model
dest = CLOUDIE_CHECKPOINT.with_name("encoder.onnx")
torch.manual_seed(12)
x = torch.randn(1, 3, INPUT_SIZE, INPUT_SIZE)
encoder = model.backbone.backbone
torch.onnx.export(encoder, x, str(dest), opset_version=17, input_names=["image"])
session = ort.InferenceSession(str(dest), providers=["CPUExecutionProvider"])
with torch.no_grad():
    for t in (x, torch.zeros_like(x), torch.ones_like(x)):
        out = session.run(None, {"image":t.numpy()})[0]
        np.testing.assert_allclose(out, encoder(t).numpy(), atol=0.0001, rtol=0.0001)
head = model.backbone.head
np.savez(dest.with_suffix(".npz"), w=head[1].weight.detach().numpy(), b=head[1].bias.detach().numpy(),
         cw=model.class_head.weight.detach().numpy(), cb=model.class_head.bias.detach().numpy(), p=head[0].p)
meta = dict(service._meta)
meta["encoder_sha256"] = hashlib.sha256(dest.read_bytes()).hexdigest()
dest.with_suffix(".json").write_text(json.dumps(meta), encoding="utf8")
print(dest, dest.stat().st_size)
