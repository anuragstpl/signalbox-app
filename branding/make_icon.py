# Signal Box's icon: a railway signal showing green over a set of points, on night navy.
import cairosvg

BG = "#0F1E36"

def art(scale=1.0, mono=False):
    s = scale
    X = lambda v: 512 + (v - 512) * s
    W = lambda v: v * s
    ink = "#ffffff" if mono else "#0F1E36"
    rail = "#ffffff" if mono else "#E9DFC8"
    p = []
    # points: one line splitting in two
    p.append(f'<path d="M{X(512)} {X(980)} V{X(760)} M{X(512)} {X(760)} L{X(330)} {X(980)} " fill="none" stroke="{rail}" stroke-width="{W(34)}" stroke-linecap="round"/>')
    if not mono:
        p.append(f'<path d="M{X(512)} {X(760)} L{X(694)} {X(980)}" fill="none" stroke="#5B6B86" stroke-width="{W(26)}" stroke-linecap="round"/>')
    # signal post and head
    p.append(f'<rect x="{X(492)}" y="{X(330)}" width="{W(40)}" height="{W(430)}" fill="{"#ffffff" if mono else "#C9C2B0"}"/>')
    p.append(f'<rect x="{X(392)}" y="{X(90)}" width="{W(240)}" height="{W(400)}" rx="{W(70)}" fill="{"#ffffff" if mono else "#1A1F29"}" stroke="{rail}" stroke-width="{W(14)}"/>')
    if not mono:
        p.append(f'<circle cx="{X(512)}" cy="{X(200)}" r="{W(62)}" fill="#3A2A2A"/>')
        p.append(f'<circle cx="{X(512)}" cy="{X(380)}" r="{W(110)}" fill="#2FBF71" opacity="0.25"/>')
        p.append(f'<circle cx="{X(512)}" cy="{X(380)}" r="{W(64)}" fill="#2FBF71"/>')
    else:
        p.append(f'<circle cx="{X(512)}" cy="{X(380)}" r="{W(64)}" fill="#000000"/>')
    return f'<g transform="translate(0 {W(-30)})">' + "".join(p) + "</g>"

def svg(body, bg=None):
    b = f'<rect width="1024" height="1024" fill="{bg}"/>' if bg else ""
    return f'<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">{b}{body}</svg>'

files = {"icon.svg": svg(art(1.0), BG), "icon-fg.svg": svg(art(0.7)), "icon-bg.svg": svg("", BG), "icon-mono.svg": svg(art(0.7, mono=True))}
for name, content in files.items():
    open(name, "w").write(content)
    cairosvg.svg2png(bytestring=content.encode(), write_to=name.replace(".svg", ".png"), output_width=1024, output_height=1024)
cairosvg.svg2png(bytestring=files["icon.svg"].encode(), write_to="play-icon-512.png", output_width=512, output_height=512)
print("ok")
