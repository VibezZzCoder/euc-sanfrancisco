"""Paint surface masks for estimated SF fronts. R wall, G trim, B glass, A neutral stone.
No photographs or font files are embedded. Coordinates inside each panel run from roof to street.
Run with Pillow; --check verifies the committed SFB1 and its gzip delivery copy.
"""
from pathlib import Path
import gzip, json, struct, sys
from PIL import Image, ImageDraw

SIZE = 128
image = Image.new('RGBA', (8*SIZE, 8*SIZE))
WALL=(220,0,0,0); SHADE=(149,0,0,0); TRIM=(0,190,0,0); LIGHT=(0,237,0,0); EDGE=(0,70,0,0)
DARK=(0,0,0,14); STONE=(0,0,0,101); GLASS=(0,0,245,4)

def panel(kind, variant, upper):
    im=Image.new('RGBA',(SIZE,SIZE),WALL); d=ImageDraw.Draw(im)
    rect=d.rectangle; line=d.line; poly=d.polygon
    def ledge(x,y,X,h):
        rect((x,y,X,y+h+2),fill=SHADE); rect((x,y,X,y+h),fill=TRIM);line((x,y,X,y),fill=LIGHT)
    def sash(x,y,X,Y,panes=2):
        rect((x-3,y-5,X+3,y-2),fill=TRIM);line((x-2,y-1,X+2,y-1),fill=DARK)
        rect((x-2,y-2,X+2,Y+3),fill=EDGE);rect((x,y,X,Y),fill=LIGHT);rect((x+2,y+3,X-2,Y-2),fill=GLASS)
        for i in range(1,panes):
            a=x+round((X-x)*i/panes);line((a,y+1,a,Y-1),fill=TRIM,width=2)
        line((x+1,y+(Y-y)//3,X-1,y+(Y-y)//3),fill=TRIM,width=2);ledge(x-3,Y+1,X+3,3)
    if kind in (0,3,6):
        for y in range(2,128,5):
            line((0,y,127,y), fill=(155,0,0,0))
            line((0,y+1,127,y+1), fill=(233,0,0,0))
    elif kind==5:
        for x in range(0,128,4):line((x,0,x,127), fill=SHADE)
    # Distinct side/back elevation; it never acquires an entrance or retail signage.
    if kind==7 and upper:
        # Four additional shop ground panels; reserved upper half of the civic atlas row.
        for x,X in ([(6,28),(33,58),(65,117)] if variant%2 else [(6,76),(84,118)]):
            sash(x,36,X,118 if x>78 else 99,1+variant%2)
        rect((2,8,125,33),fill=SHADE)
        d.text((64,21),['BOOKSHOP','MEND & SEW','PANTRY','TEA ROOM'][variant],fill=LIGHT,anchor='mm')
        if variant%2:ledge(0,32,127,4)
    elif kind==7:
        for x in (9,48,88):sash(x,26,x+28,80,3)
        if not upper:
            rect((82,31,118,116),fill=TRIM);rect((87,38,113,111),fill=DARK)
            for y in (113,118,123):ledge(79,y,121,2)
        ledge(0,10,127,4)
    elif kind==6:
        if upper:
            for x in [22,83]:sash(x,32,x+17,86,1)
        else: sash(76,36,100,62,2)
    elif upper:
        if kind in (0,3,4):
            # Broad bay, angled cheeks and a narrower sash above the entrance.
            for x,X,k in [(6,18,168),(19,65,240),(66,78,186)]:
                rect((x,8,X,120),fill=(k,0,0,0));ledge(x,101,X,5)
            for x,X in [(9,18),(24,41),(46,62),(66,76),(89,113)]:sash(x,26,X,90,1)
            ledge(4,13,79,5); ledge(85,16,118,5)
            for x in (9,22,36,50,64,73):rect((x,18,x+2,22),fill=EDGE)
            for x in (23,44):rect((x,104,x+17,117),outline=TRIM,width=2)
            if variant in (1,3):
                # Sawn timber trim and shingle spandrel. Keep paint off the glass.
                for x in range(21,63,6):
                    d.arc((x,107,x+6,114),0,180,fill=SHADE,width=2)
                for x in (92,109):rect((x,20,x+3,24),fill=TRIM)
            if kind==3 and variant%2==0:
                # Narrow painted-steel cantilever balcony. Braces run to the floor below.
                for x in range(78,120,5):line((x,69,x,89),fill=DARK)
                for y in (69,75,89):line((76,y,122,y),fill=DARK,width=2)
                for x in (80,115):line((x,91,x+5,102),fill=DARK,width=2)
                for x in (78,85):line((x,4,x,69),fill=DARK)
                for y in range(7,67,7):line((78,y,85,y),fill=DARK)
        elif kind==2:
            for i,(x,X) in enumerate([(10,41),(48,79),(86,117)]):
                rect((x,49,X,90),fill=EDGE);d.pieslice((x-2,30,X+2,68),180,360,fill=TRIM)
                d.pieslice((x+1,34,X-1,66),180,360,fill=GLASS);rect((x+1,51,X-1,88),fill=GLASS)
                line(((x+X)//2,37,(x+X)//2,88),fill=TRIM,width=2);line((x,51,X,51),fill=TRIM,width=2)
                ledge(x-2,90,X+2,4)
            for x in range(4,124,5):poly([(x,20),(x+2,12),(x+7,12),(x+5,20)],fill=(0,0,0,180+x%5*11))
            if variant<2:
                for x in range(12,117,8):rect((x,79,x+2,87),fill=EDGE)
                line((9,78,118,78),fill=EDGE,width=2)
        elif kind==5:
            sash(7,28,120,62,8);ledge(0,12,127,5)
        else:
            # Stucco: single picture pane flanked by operable sashes. Some fronts have
            # a shallow tile visor, Mediterranean arches or horizontal Streamline bands.
            if kind==2 or variant==2:
                for x in range(10,117,5):
                    poly([(x,22),(x+2,12),(x+7,12),(x+5,22)],fill=(80+x%3*9,27,0,8))
            if variant==1:
                for y in (21,26,92,97):ledge(0,y,127,2)
            if variant==0:
                sash(15,31,110,89,3)
            elif variant==3:
                sash(17,31,53,89,2);sash(63,31,101,89,2)
            else:
                sash(12,33,91,88,3);sash(102,37,117,85,1)
            if variant==3:poly([(4,26),(48,4),(92,26),(48,11)],fill=EDGE)
        ledge(0,122,127,3)
    else:
        rect((0,0,127,127),fill=SHADE);ledge(0,1,127,6)
        if kind==4:
            for x,X in [(5,43),(48,69),(74,122)]:sash(x,43,X,102 if x!=48 else 119,2)
            rect((3,10,124,33),fill=EDGE);line((7,13,119,13),fill=TRIM)
            # Original non-tenant names; five-by-seven outlines in an integral facade mask.
            d.text((64,22),['CORNER MARKET','FLOWERS','BAKERY','DRY GOODS'][variant],fill=LIGHT,anchor='mm')
            for x in range(2,126,7):poly([(x+2,34),(x+8,34),(x+7,47),(x,47)],fill=TRIM if x%2==0 else EDGE)
        elif kind in (0,3):
            # A raised panelled doorway beyond the stoop, a basement sash or carriage door alongside.
            rect((72,9,116,88),fill=EDGE);rect((77,13,112,85),fill=DARK)
            rect((82,21,108,82),fill=(93,19,0,0));rect((84,24,106,39),fill=GLASS)
            for x in (85,96):
                for y in (45,66):rect((x,y,x+8,y+12),outline=TRIM,width=1)
            rect((103,56,105,59),fill=LIGHT)
            for k in range(7):
                yy=84+5*k;ledge(78-k,yy,113+k,2)
            line((70,113,77,70,81,65),fill=EDGE,width=2);line((121,113,113,70,108,65),fill=EDGE,width=2)
            if variant%2==0:
                sash(12,33,59,79,3);ledge(5,101,65,4)
                for x in range(10,64,8):line((x,106,x+6,118),fill=EDGE)
            else:
                rect((6,32,64,122),fill=DARK);rect((9,36,61,120),fill=TRIM)
                for x in range(12,60,13):
                    rect((x,43,x+8,55),fill=GLASS)
                    for y in (64,90):rect((x,y,x+8,y+18),outline=EDGE,width=1)
        else:
            end=94 if kind==5 else 77;rect((6,34,end+2,122),fill=DARK)
            rect((9,38,end,120),fill=(0,0,0,[61,148,87,197][variant]))
            for y in range(41,118,11):line((10,y,end-1,y),fill=EDGE,width=2)
            for x in range(13,end-5,11):rect((x,44,x+7,52),fill=GLASS)
            if variant%2==0:
                for x in range(14,end-4,16):
                    for y in range(65,111,20):rect((x,y,x+10,y+13),outline=EDGE)
            # Deep painted return, jamb in shade, side-lit inner door, stepped threshold.
            rect((86,28,120,123),fill=EDGE);rect((89,31,118,120),fill=DARK)
            poly([(89,31),(96,42),(96,111),(89,120)],fill=(77,0,0,4))
            rect((98,43,114,111),fill=(50,25,0,3));rect((100,46,112,66),fill=GLASS)
            for y in (71,89):rect((101,y,111,y+15),outline=EDGE)
            rect((111,78,113,81),fill=LIGHT)
            for i in range(3):ledge(95-i*2,111+i*3,116+i,1)
        ledge(0,124,127,2)
    # Only vary paint pixels: sashes, glass, metalwork and shadows keep their own finish.
    if kind in (1,2):
        pixels=im.load()
        for y in range(SIZE):
            for x in range(SIZE):
                r,g,b,a=pixels[x,y]
                if r and not (g or b or a):
                    grain=((x*197+y*109+x*y*31+variant*23)%19)-9
                    joint=28 if (x==82 and variant%2==0 or y==118) else 0
                    pixels[x,y]=(max(0,min(255,r+grain-joint)),0,0,0)
    if variant in (1,3) and kind in (0,1,2,3,4):
        line((123,0,123,127),fill=SHADE,width=3);line((122,0,122,127),fill=TRIM)
        for y in (21,105):line((121,y,124,y),fill=EDGE)
    if not upper and kind in (0,1,2,3):
        rect((4,106,12,118),fill=EDGE)
        for y in range(107,118,3):line((5,y,11,y),fill=TRIM)
    return im

for kind in range(8):
    for var in range(4):
        for upper in [0,1]:image.paste(panel(kind,var,upper),((var+4*upper)*SIZE,kind*SIZE))
# Rows are top-first; the shader reads architectural top as v=0, so no texture flip.
meta=json.dumps(dict(format='sf-house-atlas',width=image.width,height=image.height),separators=(',',':')).encode();meta+=b' '*(-len(meta)%4)
buf=b'SFB1'+struct.pack('<I',len(meta))+meta+image.tobytes()
p=Path(__file__).resolve().parents[1]/'data/region/house-atlas.bin'
for file,data in [(p,buf),(p.with_suffix('.bin.gz'),gzip.compress(buf,compresslevel=9,mtime=0))]:
    if '--check' in sys.argv:
        if file.read_bytes()!=data:raise SystemExit(f'Stale: {file}')
    else:file.write_bytes(data)
