"""Optional loopback chat-completions endpoint. Run separately from the score server."""
import json
import os
from http.server import BaseHTTPRequestHandler, HTTPServer

import torch
from transformers import AutoModelForCausalLM, AutoTokenizer

model_id = os.environ.get("LOCAL_MODEL", "Qwen/Qwen2.5-0.5B-Instruct")
device = "mps" if torch.backends.mps.is_available() else "cpu"
torch.set_num_threads(3)
tokenizer = AutoTokenizer.from_pretrained(model_id)
model = AutoModelForCausalLM.from_pretrained(
    model_id, dtype=torch.float16 if device == "mps" else torch.float32,
    use_safetensors=True,
).to(device).eval()


class Chat(BaseHTTPRequestHandler):
    def do_POST(self):
        length = int(self.headers.get("Content-Length", 0))
        if self.path != "/v1/chat/completions" or not 0 < length < 16384:
            return self.send_error(400)
        body = json.loads(self.rfile.read(length))
        prompt = tokenizer.apply_chat_template(
            body["messages"], tokenize=False, add_generation_prompt=True
        )
        inputs = tokenizer(prompt, return_tensors="pt").to(device)
        with torch.inference_mode():
            result = model.generate(
                **inputs, max_new_tokens=min(body.get("max_tokens", 48), 80),
                do_sample=False, top_p=None, temperature=None, top_k=None
            )
        text = tokenizer.decode(result[0, inputs.input_ids.shape[1]:], skip_special_tokens=True)
        data = json.dumps({"choices": [{"message": {"content": text}}]}).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)


if __name__ == "__main__":
    print("Serving", model_id, "on port 8851", flush=True)
    HTTPServer((os.getenv("MODEL_BIND", "127.0.0.1"), 8851), Chat).serve_forever()
