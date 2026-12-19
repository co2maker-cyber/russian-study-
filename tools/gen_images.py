"""단어 그림 만들기: tools/img_prompts.json (러시아어 단어 → 영어 그림 설명) 을 읽어
images/<해시>.webp 와 js/img-manifest.js 를 만든다. 설명이 빈 단어는 건너뛴다(앱에서 이모지로 표시).
해시는 음성 파일과 같은 방식(gen_audio.norm_key + fnv1a)이다. 이미 있는 그림은 다시 만들지 않는다.

    python tools/gen_images.py [--only 해시,해시] [--seed N] [--pick K] [--force]

--force: 이미 있는 그림도 모두 다시 만든다.

--pick K: 단어마다 그림을 K장 그려서 설명과 가장 잘 맞는 것(CLIP 점수)을 고른다.
"""
import json, os, sys, torch
sys.path.insert(0, os.path.dirname(__file__))
from gen_audio import norm_key, fnv1a

ROOT = os.path.join(os.path.dirname(__file__), "..")
STYLE = "{p}, children's book illustration, soft watercolor, gentle colors, simple, plain white background"
# 후보를 고를 때 이 설명과 닮을수록 감점한다 (일그러진 얼굴·손 등을 피하려고)
BAD = "ugly deformed creepy distorted face, extra fingers, malformed hands, scary, glitch"


def write_manifest():
    names = sorted(f[:-5] for f in os.listdir(os.path.join(ROOT, "images")) if f.endswith(".webp"))
    with open(os.path.join(ROOT, "js", "img-manifest.js"), "w") as f:
        f.write("// tools/gen_images.py 가 만든 파일. 그림이 있는 단어의 해시 목록.\n")
        f.write('window.WORD_IMG = "' + " ".join(names) + '";\n')
    return len(names)


def main():
    args = sys.argv[1:]
    only = set(args[args.index("--only") + 1].split(",")) if "--only" in args else None
    seed = int(args[args.index("--seed") + 1]) if "--seed" in args else 7
    pick = int(args[args.index("--pick") + 1]) if "--pick" in args else 1
    force = "--force" in args
    prompts = json.load(open(os.path.join(ROOT, "tools", "img_prompts.json")))
    os.makedirs(os.path.join(ROOT, "images"), exist_ok=True)
    todo = []
    for ru, p in prompts.items():
        h = fnv1a(norm_key(ru))
        path = os.path.join(ROOT, "images", h + ".webp")
        if not p and os.path.exists(path):
            os.remove(path)
        if not p or (only is not None and h not in only) or (only is None and not force and os.path.exists(path)):
            continue
        todo.append((p, path))
    print("만들 그림", len(todo), flush=True)
    if todo:
        from diffusers import AutoPipelineForText2Image
        pipe = AutoPipelineForText2Image.from_pretrained("stabilityai/sd-turbo", torch_dtype=torch.float32, safety_checker=None)
        pipe.set_progress_bar_config(disable=True)
        clip = None
        if pick > 1:
            from transformers import CLIPModel, CLIPProcessor
            clip = (CLIPModel.from_pretrained("openai/clip-vit-base-patch32"), CLIPProcessor.from_pretrained("openai/clip-vit-base-patch32"))
        for i, (p, path) in enumerate(todo):
            imgs = [pipe(STYLE.format(p=p), num_inference_steps=2, guidance_scale=0.0, height=384, width=384,
                         generator=torch.manual_seed(seed + k * 101)).images[0] for k in range(pick)]
            best = 0
            if clip:
                with torch.no_grad():
                    x = clip[1](text=[p, BAD], images=imgs, return_tensors="pt", padding=True)
                    lg = clip[0](**x).logits_per_image
                    best = int((lg[:, 0] - 0.5 * lg[:, 1]).argmax())
            imgs[best].resize((256, 256)).save(path, "WEBP", quality=78)
            if i % 20 == 0:
                print(i, p, flush=True); write_manifest()
    print("그림", write_manifest(), "개", flush=True)


if __name__ == "__main__":
    main()
