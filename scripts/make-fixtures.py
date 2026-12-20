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
# OCR fixture: clean printed text the engine must read back (feature batch 2).
from PIL import ImageFont
ocr = Image.new('RGB', (1200, 420), 'white')
d = ImageDraw.Draw(ocr)
bold = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', 72)
regular = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', 48)
d.text((60, 60), 'PHOTO RESIZE X', fill=(17, 17, 17), font=bold)
d.text((60, 190), 'Job photo 300 by 300', fill=(17, 17, 17), font=regular)
d.text((60, 290), 'Exact size exact KB', fill=(17, 17, 17), font=regular)
ocr.save('/tmp/pt-test/ocr.png')
# OCR language data for verify.mjs CDN interception (sandbox browser cannot
# reach jsDelivr; real users' browsers download these from the CDN).
import urllib.request
os.makedirs('/tmp/pt-test/lang', exist_ok=True)
for lang in ('eng', 'ben'):
    dest = f'/tmp/pt-test/lang/{lang}.traineddata.gz'
    if not os.path.exists(dest):
        urllib.request.urlretrieve(
            f'https://cdn.jsdelivr.net/npm/@tesseract.js-data/{lang}/4.0.0_best_int/{lang}.traineddata.gz', dest)
print('fixtures:', sorted(os.listdir('/tmp/pt-test')))
# Feature batch 3: heavy 2-page scanned-style PDF the compressor must shrink.
scan_pages = []
for pno in range(2):
    pg = Image.new('RGB', (1240, 1754))
    pp = pg.load()
    for y in range(1754):
        for x in range(1240):
            n = random.randint(-45, 45)
            pp[x, y] = (max(0, min(255, 200 + n)), max(0, min(255, 195 + n)), max(0, min(255, 180 + n)))
    dd = ImageDraw.Draw(pg)
    for i in range(20):
        dd.rectangle([100, 120 + i * 78, 100 + random.randint(700, 1040), 150 + i * 78], fill=(40, 40, 40))
    scan_pages.append(pg)
scan_pages[0].save('/tmp/pt-test/big-scan.pdf', save_all=True, append_images=scan_pages[1:], quality=96)
print('fixtures done')
# Phase 3: photo carrying real EXIF + GPS the metadata tool must read,
# and the cleaned copy must provably drop.
from PIL.ExifTags import IFD
from PIL.TiffImagePlugin import IFDRational
eximg = Image.new('RGB', (800, 600), (120, 160, 200))
ed = ImageDraw.Draw(eximg)
ed.rectangle([100, 100, 700, 500], fill=(200, 120, 60))
ex = eximg.getexif()
ex[271] = 'TestCam'
ex[272] = 'PhotoResizeX Test Phone'
ex[306] = '2026:12:20 02:30:00'
exif_ifd = ex.get_ifd(IFD.Exif)
exif_ifd[36867] = '2026:12:20 02:30:00'
exif_ifd[33434] = IFDRational(1, 125)
exif_ifd[33437] = IFDRational(18, 10)
exif_ifd[34855] = 200
gps = ex.get_ifd(IFD.GPSInfo)
gps[1] = 'N'; gps[2] = (IFDRational(23, 1), IFDRational(48, 1), IFDRational(0, 1))
gps[3] = 'E'; gps[4] = (IFDRational(90, 1), IFDRational(24, 1), IFDRational(0, 1))
eximg.save('/tmp/pt-test/exif.jpg', quality=92, exif=ex.tobytes())
print('exif fixture done')
# Image upscaler: exact 300x300 input the 2x output must double to 600x600.
small = Image.new('RGB', (300, 300), (70, 130, 110))
sd = ImageDraw.Draw(small)
sd.ellipse([75, 45, 225, 195], fill=(235, 190, 150))
sd.rectangle([45, 195, 255, 300], fill=(25, 60, 90))
small.save('/tmp/pt-test/small-300.jpg', quality=92)
print('small fixture done')
# Image upscaler zoom preview: detailed centre (sign + windows) so the
# before/after edge difference is measurable, not flat colour.
det = Image.new('RGB', (640, 480), (135, 190, 225))
dd = ImageDraw.Draw(det)
for x in range(0, 640, 64):
    dd.line([(x, 0), (x - 80, 480)], fill=(105, 165, 205), width=3)
for bx, by, bw, bh, c in [(30, 150, 180, 330, (190, 105, 70)),
                          (225, 90, 210, 390, (225, 190, 130)),
                          (450, 170, 170, 310, (120, 150, 170))]:
    dd.rectangle([bx, by, bx + bw, by + bh], fill=c, outline=(70, 60, 55), width=3)
    for yy in range(by + 25, by + bh - 35, 48):
        for xx in range(bx + 18, bx + bw - 35, 42):
            dd.rectangle([xx, yy, xx + 24, yy + 30], fill=(45, 75, 105),
                         outline=(245, 240, 220), width=2)
            dd.line([(xx, yy + 15), (xx + 24, yy + 15)], fill=(245, 240, 220), width=1)
bold34 = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', 34)
reg22 = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', 22)
dd.rectangle([205, 205, 435, 285], fill=(250, 248, 238), outline=(15, 92, 70), width=4)
dd.text((222, 218), 'PHOTO 2x', fill=(15, 92, 70), font=bold34)
dd.text((224, 256), 'sharp edges', fill=(35, 35, 35), font=reg22)
for cx, cy, r in [(95, 390, 55), (150, 420, 42), (540, 405, 58), (585, 440, 40)]:
    dd.ellipse([cx - r, cy - r, cx + r, cy + r], fill=(35, 125, 70), outline=(20, 85, 45), width=3)
    for a in range(-r, r, 14):
        dd.line([(cx + a, cy - r + 8), (cx - a // 2, cy + r - 8)], fill=(70, 165, 90), width=2)
det.save('/tmp/pt-test/upscaler-detail.jpg', quality=92)
print('upscaler detail fixture done')
