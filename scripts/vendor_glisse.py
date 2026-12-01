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
# the moment a tab is pressed and keeps it lifted until the finger leaves, so a
# quick tap grows the glass and shrinks it back like a short drag. A tab bar (a
# bar with no thumb; segmented controls are left as they are) now lifts only once
# the press is held 150 ms (Glisse's own hold, see held()) or moves; a tap just
# moves the selection to the tab. That move is a glide: the same settle spring
# (REST), sampled into keyframes and run with Web Animations on transform alone,
# which browsers play off the main thread, so drawing the new page can't stop it
# halfway. While it runs the bar stays data-away, so both labels stay drawn.
segments = swap(segments, """	let lensing = false;
	const mark = () => bar.toggleAttribute("data-away", active < 0 || Math.abs(state.x - active * slot) > .5);""", """	let lensing = false;
	let gliding = null;
	const mark = () => bar.toggleAttribute("data-away", !!gliding || active < 0 || Math.abs(state.x - active * slot) > .5);""")
segments = swap(segments, """	const settle = (instant = false) => {
		mark();
		if (gesture) return;
		const show = active >= 0;
		if (show) delete bar.dataset.hidden;
		else bar.dataset.hidden = "";
		if (show) move(active * slot, false, instant || !shown);
		shown = show;
	};""", """	const visualX = () => gliding ? new DOMMatrixReadOnly(getComputedStyle(lens).transform).m41 : state.x;
	const stopGlide = () => {
		if (!gliding) return;
		const at = visualX();
		const { animations } = gliding;
		gliding = null;
		animations.forEach((animation) => animation.cancel());
		x.set(at, true);
		mark();
	};
	const glide = (to) => {
		if (gliding && gliding.to === to) return;
		const from = visualX();
		stopGlide();
		x.set(to, true);
		lift.set(0, true);
		if (Math.abs(to - from) < .5 || document.hidden || prefersReducedMotion()) {
			mark();
			return;
		}
		const spring = {
			value: 0,
			target: 1,
			velocity: 0,
			stiffness: REST[0],
			damping: REST[1]
		};
		const path = [0];
		while (path.length < 120 && (Math.abs(1 - spring.value) > 1e-3 || Math.abs(spring.velocity) > .01)) {
			advance(spring, 1 / 120);
			path.push(spring.value);
		}
		path[path.length - 1] = 1;
		const frames = (draw) => path.map((p) => ({ transform: draw(from + (to - from) * p) }));
		const timing = {
			duration: (path.length - 1) / 120 * 1e3,
			easing: "linear"
		};
		const animations = [
			lens.animate(frames((at) => `translateX(${at}px) scale(1, 1)`), timing),
			tint.animate(frames((at) => `translateX(${at}px) scale(1, 1)`), timing),
			row.animate(frames((at) => `scale(1, 1) translate(${-at}px, 0px)`), timing)
		];
		gliding = {
			to,
			animations
		};
		mark();
		animations[0].finished.then(() => {
			if (gliding?.animations !== animations) return;
			gliding = null;
			mark();
		}, () => {});
	};
	const settle = (instant = false) => {
		mark();
		if (gesture) return;
		const show = active >= 0;
		if (show) delete bar.dataset.hidden;
		else bar.dataset.hidden = "";
		if (show && !thumb && !instant && shown && state.lift < .01) glide(active * slot);
		else if (show) {
			stopGlide();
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
		stopGlide();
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
			stopGlide();
			if (gesture) clearTimeout(gesture.timer);
			x.stop();""")

parts = [
    cut(23, 106, '// src/internal/spring.ts', '}'),
    press,
    cut(218, 239, '// src/internal/svg.ts', '}'),
    cut(240, 1103, '// src/internal/lens.ts', '}'),
    cut(1890, 2014, '// src/internal/refraction.ts', '}'),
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
 * twentieths. And a tab bar's tap is an iPhone's: the lens lifts only once a
 * press is held or moves, and a tap glides the selection to its tab with Web
 * Animations (Glisse's settle spring, sampled), off the main thread. Nothing
 * else. (Don't shrink a lens filter's region to the lens: Safari then draws the
 * start of the label row inside the lens.)
 *
{notice}
 */
/* eslint-disable */
{chr(10).join(parts)}

export {{
	presser,
	paintRim,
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
