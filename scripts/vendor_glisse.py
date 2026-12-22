#!/usr/bin/env python3
"""Rebuilds web/liquid-glass/glisse.js and glisse.css from the Glisse package.

The Liquid Glass kit (web/liquid-glass/) is Glisse's own code
(https://github.com/0kzh/glisse, MIT): its springs, press feel, lens maps and
filters, rim light, the behaviour of its tab bar, segmented control, switch,
slider and menu, and its stylesheet. Glisse ships them inside React
components; this script copies the parts that are plain DOM code out of its
published build, so a page with no React and no build step can use them.
liquid-glass.js, beside them, does what the React components did.

Usage (only needed to move to another Glisse version; check the line numbers
below against the new build first, the script stops if they no longer fit):

    npm pack glisse@0.6.0 && tar xzf glisse-0.6.0.tgz
    python3 scripts/vendor_glisse.py package
"""
import pathlib
import sys

VERSION = '0.6.0'
OUT = pathlib.Path(__file__).resolve().parent.parent / 'web' / 'liquid-glass'

pkg = pathlib.Path(sys.argv[1])
src = (pkg / 'dist' / 'index.js').read_text().split('\n')
css = (pkg / 'dist' / 'styles.css').read_text()
lic = (pkg / 'LICENSE').read_text().strip()
notice = '\n'.join(' * ' + line if line else ' *' for line in lic.split('\n'))


def cut(first, last, starts, ends):
    """Lines first..last (1-indexed, inclusive), checked against their first and last line."""
    lines = src[first - 1:last]
    assert lines[0].strip().startswith(starts), (first, lines[0])
    assert lines[-1].strip().startswith(ends), (last, lines[-1])
    return '\n'.join(lines)


def swap(text, old, new):
    assert old in text, old[:60]
    return text.replace(old, new)


def effect(name, refs, first, last, starts, opened):
    """The body of a component's effect as a function of the refs it reads.

    Glisse keeps a component's DOM work in a React effect that reads its
    elements off refs ({ current }) and returns its own clean-up. Given
    objects of the same shape, the body runs as it is.
    """
    assert src[first - 2].strip() == opened, (first - 1, src[first - 2])
    body = cut(first, last, starts, '};')
    return f'function {name}({{ {", ".join(refs)} }}) {{\n{body}\n}}'


# press.ts: the body of the usePress hook as a plain function. A page listens
# for presses as a whole (its buttons may be redrawn at any time), so the
# function hands back its handlers instead of adding listeners itself.
press = cut(107, 217, '// src/internal/press.ts', '}')
press = swap(press, """function usePress(ref) {
	useEffect(() => {
		const el = ref.current;
		if (!el) return;
		const value = [""", """function presser(el) {
		const value = [""")
press = swap(press, """		const reset = () => end();
		el.addEventListener("pointerdown", down);
		window.addEventListener("blur", reset);
		return () => {
			end();
			springs.forEach((spring) => spring.stop());
			el.removeEventListener("pointerdown", down);
			window.removeEventListener("blur", reset);
			el.style.removeProperty("scale");
			el.style.removeProperty("translate");
		};
	}, [ref]);
}""", """		return { down, end: () => end() };
}""")

# segments.tsx: attach(), with two changes for speed, neither visible. The two
# springs (slide and lift) move in the same frame and each painted the whole
# bar, label filter included, so the bar is painted once per frame, after both.
# And the label lens's bend is stepped in twentieths, as Glisse already steps
# its backdrop lens, so its SVG filter isn't rebuilt every frame while only the
# lift changes.
segments = cut(2788, 3066, 'const held', '}')
segments = swap(segments, """	const x = createSpring(0, REST[0], REST[1], (value) => {
		state.x = value;
		paint();
	});
	const lift = createSpring(0, REST[2], REST[3], (value) => {
		state.lift = value;
		paint();
	});""", """	let painting = false;
	const repaint = () => {
		if (painting) return;
		painting = true;
		queueMicrotask(() => {
			painting = false;
			paint();
		});
	};
	const x = createSpring(0, REST[0], REST[1], (value) => {
		state.x = value;
		repaint();
	});
	const lift = createSpring(0, REST[2], REST[3], (value) => {
		state.lift = value;
		repaint();
	});""")
segments = swap(segments, """		refraction.update(amount);""", """		refraction.update(Math.round(amount * 20) / 20);""")

# segments.tsx again: a tap on a tab bar, as on an iPhone. Glisse lifts the lens
# the moment a tab is pressed, follows the finger and sets it down when the finger
# leaves, so a quick tap lifts it only part way, like a short drag. A tab bar (a
# bar with no thumb; segmented controls are left as they are) now does that only
# once a press is held 150 ms (Glisse's own hold, see held()) or moves. A tap plays
# the whole move on its own: the selection lifts all the way into the lens, as far
# and as bright as under a held press (HOP_RISE), carries over to the tab (HOP, a
# spring softer than REST, so the lens is seen on its way) and sets down on REST's
# lift spring once it's fully lifted and within HOP_LAND of the trip from the tab. A tab that's a link to another address on the page (#/plan) opens a page,
# drawn on hashchange: the hop sets off from a listener added at the tap, so after
# the page's own listeners have drawn it, and that drawing can't stop it halfway.
# Otherwise (a button, the keyboard, a page that selects a tab) it sets off on the
# next frame, after whatever is being drawn now.
segments = swap(segments, """	let lensing = false;""", """	let lensing = false;
	let hop = null;
	let hopTo = null;
	let hopFrame = 0;
	let hopTimer = 0;
	let hopWait = null;
	let opening = false;""")
segments = swap(segments, """	const paint = () => {
		const { x, lift } = state;""", """	const paint = () => {
		if (hop && state.lift >= .99 && Math.abs(hop.to - state.x) <= Math.abs(hop.to - hop.from) * HOP_LAND) land();
		const { x, lift } = state;""")
segments = swap(segments, """	const settle = (instant = false) => {
		mark();
		if (gesture) return;
		const show = active >= 0;
		if (show) delete bar.dataset.hidden;
		else bar.dataset.hidden = "";
		if (show) move(active * slot, false, instant || !shown);
		shown = show;
	};""", """	const cancelHop = () => {
		cancelAnimationFrame(hopFrame);
		clearTimeout(hopTimer);
		if (hopWait) window.removeEventListener("hashchange", hopWait);
		hopFrame = hopTimer = 0;
		hopWait = null;
		hopTo = null;
		hop = null;
	};
	const land = () => {
		hop = null;
		delete bar.dataset.lifted;
		delete lens.dataset.pressed;
		lift.tune(REST[2], REST[3]);
		lift.set(0);
	};
	const startHop = (to) => {
		cancelHop();
		if (gesture) return;
		if (Math.abs(to - state.x) < .5 && state.lift < .01) return;
		if (document.hidden || prefersReducedMotion()) {
			move(to, false, true);
			return;
		}
		hop = {
			from: state.x,
			to
		};
		bar.dataset.lifted = "";
		bar.dataset.refracting = "";
		lens.dataset.pressed = "";
		glass.style.setProperty("--lg-x", `${clamp((padding + to + slot / 2) / bar.clientWidth * 100, 0, 100)}%`);
		lens.style.setProperty("--lg-x", "50%");
		x.tune(HOP[0], HOP[1]);
		lift.tune(HOP_RISE[0], HOP_RISE[1]);
		x.set(to);
		lift.set(1);
	};
	const scheduleHop = (to) => {
		if (hop) {
			if (hop.to !== to) {
				hop.from = state.x;
				hop.to = to;
				x.set(to);
			}
			return;
		}
		if (hopTo === to) return;
		cancelHop();
		hopTo = to;
		if (!opening) {
			hopFrame = requestAnimationFrame(() => startHop(to));
			return;
		}
		hopWait = () => {
			hopWait = null;
			startHop(to);
		};
		window.addEventListener("hashchange", hopWait, { once: true });
		hopTimer = setTimeout(() => startHop(to), 150);
	};
	const settle = (instant = false) => {
		mark();
		if (gesture) return;
		const show = active >= 0;
		if (show) delete bar.dataset.hidden;
		else bar.dataset.hidden = "";
		if (show && !thumb && !instant && shown && (hop || state.lift < .01)) scheduleHop(active * slot);
		else if (show) {
			cancelHop();
			move(active * slot, false, instant || !shown);
		}
		shown = show;
	};""")
segments = swap(segments, """	const release = () => {
		const old = gesture;
		gesture = null;""", """	const release = () => {
		const old = gesture;
		gesture = null;
		if (old) clearTimeout(old.timer);""")
segments = swap(segments, """		suppressClick = false;
		bar.dataset.lifted = "";
		bar.dataset.refracting = "";
		delete bar.dataset.hidden;
		lens.dataset.pressed = "";
		light(event, box);
		move(gesture.anchor, true, !shown);
		shown = true;
	};
	const onPointerMove = (event) => {
		if (event.pointerId !== gesture?.id) return;
		if (!gesture.moved && Math.abs(event.clientX - gesture.x) > 6) {
			gesture.moved = true;
			bar.setPointerCapture(event.pointerId);
		}
		if (gesture.moved) move(position(event), true);
		light(event, gesture.box);
	};""", """		suppressClick = false;
		gesture.last = event;
		if (thumb) liftUp();
		else gesture.timer = setTimeout(liftUp, 150);
	};
	const liftUp = () => {
		if (!gesture || gesture.lifted) return;
		clearTimeout(gesture.timer);
		gesture.lifted = true;
		cancelHop();
		bar.dataset.lifted = "";
		bar.dataset.refracting = "";
		delete bar.dataset.hidden;
		lens.dataset.pressed = "";
		light(gesture.last, gesture.box);
		move(gesture.anchor, true, !shown);
		shown = true;
	};
	const onPointerMove = (event) => {
		if (event.pointerId !== gesture?.id) return;
		gesture.last = event;
		if (!gesture.moved && Math.abs(event.clientX - gesture.x) > 6) {
			gesture.moved = true;
			bar.setPointerCapture(event.pointerId);
			liftUp();
		}
		if (!gesture.lifted) return;
		if (gesture.moved) move(position(event), true);
		light(event, gesture.box);
	};""")
segments = swap(segments, """		destroy() {
			cancelAnimationFrame(settleFrame);
			x.stop();""", """		destroy() {
			cancelAnimationFrame(settleFrame);
			cancelHop();
			if (gesture) clearTimeout(gesture.timer);
			x.stop();""")
segments = swap(segments, """		if (tab instanceof HTMLAnchorElement) {
			active = index;
			settle();
		}""", """		if (tab instanceof HTMLAnchorElement) {
			active = index;
			opening = !!tab.hash && tab.hash !== location.hash && tab.pathname === location.pathname;
			settle();
			opening = false;
		}""")
segments = swap(segments, """const UNDER = .5;""", """const UNDER = .5;
const HOP = [
	400,
	38
];
const HOP_RISE = [
	900,
	55
];
const HOP_LAND = .15;""")

# refraction.ts: the rim light, for speed only (the pictures are the same, byte for
# byte). rimMap worked out every pixel of a glass, though only its outline is lit, so a
# row now skips from one side to the other. And paintRim is in two steps, rimOf (measure
# the glass, draw its rim) and lay it on, so a page with many can measure them all before
# it changes any: changing one makes the browser work out the page's styles again before
# it can measure the next.
rim = cut(1890, 2014, '// src/internal/refraction.ts', '}')
rim = swap(rim, """	for (let row = 0; row < rows; row++) for (let column = 0; column < columns; column++) {
		const x = (column + .5) / columns * width - halfWidth;
		const y = (row + .5) / rows * height - halfHeight;""", """	const side = Math.ceil((Math.max(corner, 2 * RIM_WIDTH) + 1) / width * columns);
	for (let row = 0; row < rows; row++) for (let column = 0; column < columns; column++) {
		const y = (row + .5) / rows * height - halfHeight;
		if (column === side && column < columns - side && halfHeight - Math.abs(y) > 2 * RIM_WIDTH) column = columns - side;
		const x = (column + .5) / columns * width - halfWidth;""")
rim = swap(rim, """function paintRim(element) {""", """function rimOf(element) {""")
rim = swap(rim, """	element.style.setProperty("--lg-rim", url);
	element.setAttribute("data-rim", "");
}""", """	return url;
}
function paintRim(element, url = rimOf(element)) {
	if (!url) return;
	element.style.setProperty("--lg-rim", url);
	element.setAttribute("data-rim", "");
}""")

parts = [
    cut(23, 106, '// src/internal/spring.ts', '}'),
    press,
    cut(218, 239, '// src/internal/svg.ts', '}'),
    cut(240, 1103, '// src/internal/lens.ts', '}'),
    rim,
    cut(2015, 2040, 'const repaints', '}'),
    cut(2041, 2072, 'function whenIdle', 'const refractsBackdrop'),
    cut(2172, 2355, 'const SELECTION_PROPERTIES', '}'),
    '// src/menu.tsx (its effect)',
    cut(2451, 2452, 'const clamp$1', 'const resistance'),
    effect('attachMenu', ['triggerRef', 'cardRef', 'surfaceRef', 'glyphRef', 'contentRef', 'plateRef', 'morphRef', 'latest', 'setPhase'],
           2495, 2707, 'const trigger = triggerRef.current;', 'if (!mounted) return;'),
    segments,
    '// src/slider.tsx (its effect)',
    cut(3233, 3240, 'const LENS$1', '};'),
    effect('attachSlider', ['rootRef', 'inputRef', 'bedRef', 'magnifiedRef', 'thumbRef', 'faceRef', 'lensRef'],
           3253, 3287, 'const input = inputRef.current;', 'useEffect(() => {'),
    '// src/switch.tsx (its effect)',
    cut(3341, 3350, 'const TRAVEL', '};'),
    effect('attachSwitch', ['ref', 'bedRef', 'insetRef', 'fillRef', 'insetFillRef', 'thumbRef', 'faceRef', 'latest', 'springs'],
           3385, 3506, 'const el = ref.current;', 'useEffect(() => {'),
]

js = f"""/*
 * Liquid Glass, from Glisse {VERSION} (https://github.com/0kzh/glisse).
 *
 * This file is Glisse's own code, copied from its published build
 * (dist/index.js) by scripts/vendor_glisse.py: the springs, the press feel,
 * the lens maps and SVG filters, the rim light, and the behaviour of the tab
 * bar, segmented control, switch, slider and menu. Don't edit it by hand;
 * rerun the script.
 *
 * Left out: Glisse's React components (liquid-glass.js does their job) and
 * its WebGL lens for content marked data-glisse-backdrop (drawn.ts).
 * Changed: usePress is a plain function (presser) that hands back its
 * handlers, and the effects of Menu, Slider and Switch are functions
 * (attachMenu, attachSlider, attachSwitch) of the refs they read. For speed,
 * attach() paints the bar once per frame and steps its label lens's bend in
 * twentieths, rimMap skips a glass's unlit middle, and paintRim's measuring
 * (rimOf) can be done apart from its painting. And a tab bar's tap is an
 * iPhone's: a quick tap lifts the selection into the lens, carries it to the
 * tab and sets it down, on its own, after the page the tap opens has drawn; the
 * lens follows the finger only once
 * a press is held or moves. Nothing else. (Don't shrink a lens filter's region
 * to the lens: Safari then draws the start of the label row inside the lens.)
 *
{notice}
 */
/* eslint-disable */
{chr(10).join(parts)}

export {{
	presser,
	paintRim,
	rimOf,
	onThemeChange,
	refractsBackdrop,
	fitBackdropLens,
	fitSelection,
	attach,
	attachMenu,
	attachSlider,
	attachSwitch,
	GLASS,
	LENS$2 as TAB_LENS,
	SEGMENT_LENS,
	TRAVEL
}};
"""
OUT.mkdir(exist_ok=True)
(OUT / 'glisse.js').write_text(js)

sheet = f"""/*
 * Liquid Glass styles, from Glisse {VERSION} (https://github.com/0kzh/glisse):
 * its stylesheet (dist/styles.css), copied as it is by
 * scripts/vendor_glisse.py. Don't edit it by hand; put your own rules in a
 * stylesheet loaded after this one.
 *
{notice}
 */
{css.rstrip()}
"""
(OUT / 'glisse.css').write_text(sheet)
(OUT / 'GLISSE-LICENSE').write_text(lic + '\n')
print(f'glisse.js {len(js)} bytes, glisse.css {len(sheet)} bytes')
