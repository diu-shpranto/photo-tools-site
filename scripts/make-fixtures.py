# Sample files for scripts/verify.mjs -> /tmp/pt-test/
from PIL import Image, ImageDraw
import random, os
random.seed(7)
os.makedirs('/tmp/pt-test', exist_ok=True)
img = Image.new('RGB', (1600, 1200))
px = img.load()
for y in range(1200):
    for x in range(1600):
        n = random.randint(-38, 38)
        px[x, y] = (max(0, min(255, 90 + x // 9 + n)),
                    max(0, min(255, 150 - y // 11 + n)),
                    max(0, min(255, 70 + (x + y) // 16 + n)))
d = ImageDraw.Draw(img)
d.ellipse([560, 180, 1040, 660], fill=(235, 190, 150))
d.rectangle([480, 660, 1120, 1200], fill=(20, 110, 105))
img.save('/tmp/pt-test/photo.jpg', quality=95)
img.save('/tmp/pt-test/photo.png')
sig = Image.new('RGB', (900, 300), (232, 230, 224))
d = ImageDraw.Draw(sig)
d.line([(80,210),(180,90),(260,230),(360,120),(470,200),(580,80),(700,190),(820,140)], fill=(25,25,90), width=9)
sig.save('/tmp/pt-test/signature.jpg', quality=92)
import pillow_heif
pillow_heif.register_heif_opener()
img.save('/tmp/pt-test/photo.heic')
pdf = Image.new('RGB', (1240, 1754), 'white')
d = ImageDraw.Draw(pdf)
d.rectangle([100, 100, 1140, 260], fill=(14, 124, 123))
for i in range(12):
    d.rectangle([100, 340 + i * 100, 100 + random.randint(600, 1000), 380 + i * 100], fill=(60, 60, 60))
pdf.save('/tmp/pt-test/doc.pdf')
print('fixtures:', sorted(os.listdir('/tmp/pt-test')))
