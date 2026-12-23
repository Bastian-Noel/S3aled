/**
 * Draws the pictures of the documentation, in each language: `node scripts/visuals/build.mjs`.
 * Texts are in `texts/<code>.json`, results in `docs/assets/<code>/`. The movements stop when the reader asked for less motion.
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const out = resolve(here, "../../docs/assets");
const C = { paper: "#f4f1e9", card: "#fbfaf5", ink: "#26312d", soft: "#626b66", line: "#ddd8cb", blue: "#7890bb", blueDeep: "#566f9a", blueSoft: "#dce4ee", sage: "#b8c9ad", sageDeep: "#647c60", rose: "#e3c3c0", roseDeep: "#a8706b", peach: "#e9cfb0", mist: "#cad8e7" };
const SERIF = "'Iowan Old Style','Palatino Linotype',Palatino,Georgia,'Noto Serif','Noto Serif CJK SC',serif";
const SANS = "Avenir Next,Segoe UI,Helvetica Neue,Helvetica,Arial,'Noto Sans','Noto Sans CJK SC',sans-serif";

const esc = (text) => String(text).replace(/[&<>"]/gu, (mark) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[mark]);
/** Close enough to lay out a line: no font can be measured here. */
const widthOf = (text, size) => [...text].reduce((sum, letter) => sum + (/[\u2e80-\u9fff\uac00-\ud7af\uff00-\uffef]/u.test(letter) ? 1 : /[\u0980-\u09ff]/u.test(letter) ? 0.68 : /[\u0900-\u097f]/u.test(letter) ? 0.52 : /[а-яёα-ωά-ώ]/u.test(letter) ? 0.6 : /[A-ZÀ-ÞА-ЯΑ-Ω@#%&mwMW]/u.test(letter) ? 0.7 : /[ iljtf.,:;'’|!()]/u.test(letter) ? 0.31 : 0.54), 0) * size;
function lines(text, size, width) {
  const units = /[\u2e80-\u9fff\uac00-\ud7af]/u.test(text) && !text.includes(" ") ? [...text] : text.split(/(?<= )/u);
  const result = [""];
  for (const unit of units) {
    if (result.at(-1) && widthOf(result.at(-1) + unit.trimEnd(), size) > width) result.push("");
    result[result.length - 1] += unit;
  }
  return result.map((line) => line.trim());
}
/** A text in its box: smaller before it wraps on too many lines. */
function text(value, x, y, { size = 16, width = 9999, max = 2, anchor = "start", fill = C.ink, weight = 400, serif = false, extra = "" } = {}) {
  let actual = size;
  while (lines(value, actual, width).length > max && actual > size * 0.6) actual -= 0.5;
  const rows = lines(value, actual, width);
  return `<text x="${x}" y="${y}" font-family="${serif ? SERIF : SANS}" font-size="${actual}" font-weight="${weight}" fill="${fill}" text-anchor="${anchor}" ${extra}>${rows.map((row, index) => `<tspan x="${x}" dy="${index ? actual * 1.28 : 0}">${esc(row)}</tspan>`).join("")}</text>`;
}
const CALM = "@media (prefers-reduced-motion:reduce){*{animation:none!important}}";
const svg = (width, height, label, style, body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="${esc(label)}"><title>${esc(label)}</title><defs>
<filter id="shadow" x="-20%" y="-20%" width="140%" height="150%"><feDropShadow dx="0" dy="10" stdDeviation="12" flood-color="${C.ink}" flood-opacity=".16"/></filter>
<filter id="lift" x="-30%" y="-30%" width="160%" height="170%"><feDropShadow dx="0" dy="5" stdDeviation="6" flood-color="${C.ink}" flood-opacity=".18"/></filter>
<filter id="goo" x="-40%" y="-40%" width="180%" height="180%" color-interpolation-filters="sRGB"><feGaussianBlur in="SourceGraphic" stdDeviation="7" result="b"/><feColorMatrix in="b" values="1 0 0 0 0 0 1 0 0 0 0 0 1 0 0 0 0 0 20 -9"/></filter>
<pattern id="grain" width="26" height="26" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="1" fill="${C.ink}" opacity=".07"/></pattern>
</defs><style>${style}${CALM}</style>${body}</svg>\n`;
/** The paper sheet every picture is drawn on. Its margin stays transparent: things may come out of it. */
const sheet = (x, y, width, height) => `<rect x="${x}" y="${y}" width="${width}" height="${height}" rx="30" fill="${C.paper}" filter="url(#shadow)"/><rect x="${x}" y="${y}" width="${width}" height="${height}" rx="30" fill="url(#grain)"/><rect x="${x + 0.75}" y="${y + 0.75}" width="${width - 1.5}" height="${height - 1.5}" rx="29" fill="none" stroke="${C.line}" stroke-width="1.5"/>`;
/** The three dots of the logo: apart at rest, they meet and part again. */
const logo = (x, y, scale) => `<g transform="translate(${x} ${y}) scale(${scale})" filter="url(#goo)"><circle class="d1" cx="0" cy="-26" r="17" fill="${C.blue}"/><circle class="d2" cx="-25" cy="17" r="17" fill="${C.sage}"/><circle class="d3" cx="25" cy="17" r="17" fill="${C.rose}"/></g>`;
const LOGO = `.d1,.d2,.d3{animation:7s ease-in-out infinite}.d1{animation-name:a1}.d2{animation-name:a2}.d3{animation-name:a3}@keyframes a1{0%,55%,100%{transform:none}70%,80%{transform:translateY(15px)}}@keyframes a2{0%,55%,100%{transform:none}70%,80%{transform:translate(12px,-7px)}}@keyframes a3{0%,55%,100%{transform:none}70%,80%{transform:translate(-12px,-7px)}}`;
/** A sheet of paper with a folded corner. */
const file = (color, extra = "") => `<g ${extra}><path d="M0 6a6 6 0 0 1 6-6h34l18 18v50a6 6 0 0 1-6 6H6a6 6 0 0 1-6-6Z" fill="${C.card}" stroke="${C.line}" stroke-width="1.5"/><path d="M40 0v12a6 6 0 0 0 6 6h12Z" fill="${color}"/><path d="M12 34h30M12 44h34M12 54h20" stroke="${color}" stroke-width="4" stroke-linecap="round"/></g>`;
const folder = (color, dark) => `<path d="M0 12a8 8 0 0 1 8-8h26l10 12h48a8 8 0 0 1 8 8v44a8 8 0 0 1-8 8H8a8 8 0 0 1-8-8Z" fill="${dark}"/><path d="M0 28h100v40a8 8 0 0 1-8 8H8a8 8 0 0 1-8-8Z" fill="${color}"/>`;
const drum = (color, dark, width = 110, height = 104) => `<path d="M0 16v${height - 32}c0 9 ${width * 0.22} 16 ${width / 2} 16s${width / 2}-7 ${width / 2}-16V16Z" fill="${color}"/><ellipse cx="${width / 2}" cy="16" rx="${width / 2}" ry="16" fill="${dark}"/><path d="M0 ${height * 0.42}c0 9 ${width * 0.22} 16 ${width / 2} 16s${width / 2}-7 ${width / 2}-16M0 ${height * 0.66}c0 9 ${width * 0.22} 16 ${width / 2} 16s${width / 2}-7 ${width / 2}-16" fill="none" stroke="${C.card}" stroke-width="2.5" opacity=".75"/>`;
const lock = (color, dark) => `<path d="M11 22v-8a13 13 0 0 1 26 0v8" fill="none" stroke="${dark}" stroke-width="6"/><rect y="20" width="48" height="38" rx="9" fill="${color}"/><circle cx="24" cy="36" r="5" fill="${dark}"/><path d="M24 38v9" stroke="${dark}" stroke-width="4" stroke-linecap="round"/>`;
const screen = (width, height, inside = "") => `<rect width="${width}" height="${height}" rx="12" fill="${C.card}" stroke="${C.line}" stroke-width="1.5"/><path d="M0 26h${width}" stroke="${C.line}" stroke-width="1.5"/><circle cx="16" cy="13" r="4" fill="${C.rose}"/><circle cx="30" cy="13" r="4" fill="${C.peach}"/><circle cx="44" cy="13" r="4" fill="${C.sage}"/>${inside}`;
const person = (color, dark) => `<circle cx="26" cy="17" r="16" fill="${dark}"/><path d="M0 66c0-20 11-30 26-30s26 10 26 30Z" fill="${color}"/>`;
/** Dots moving along a road, drawn as a dotted line under them. */
const road = (path, color, { count = 4, seconds = 5, dash = "2 9", radius = 6 } = {}) => `<path d="${path}" fill="none" stroke="${color}" stroke-width="3" stroke-linecap="round" stroke-dasharray="${dash}" opacity=".6"/>${Array.from({ length: count }, (_, index) => `<circle r="${radius}" fill="${color}"><animateMotion dur="${seconds}s" begin="${(-index * seconds / count).toFixed(2)}s" repeatCount="indefinite" path="${path}"/></circle>`).join("")}`;
const FLOAT = `.f{animation:f 6s ease-in-out infinite}.f2{animation:f 7.5s -2s ease-in-out infinite}.f3{animation:f 6.800s -4s ease-in-out infinite}@keyframes f{50%{transform:translateY(-9px)}}`;
const title = (value, x, y, width) => text(value, x, y, { size: 30, width, max: 1, serif: true });

/** Visible from one moment to another of a loop, in percent. The others rest hidden, or shown when `rest` is set. */
const phase = (name, seconds, from, to, rest = 0) => `.${name}{opacity:${rest};animation:${name} ${seconds}s linear infinite}@keyframes ${name}{${from > 0 ? `0%,${from}%{opacity:0}${from + 2}%` : "0%"},${to - 2}%{opacity:1}${to >= 100 ? "100%{opacity:1}" : `${to}%,100%{opacity:0}`}}`;
const pill = (value, x, y, fill, { size = 15, color = C.ink, anchor = "middle", pad = 16, extra = "" } = {}) => { const width = Math.round(widthOf(value, size) + pad * 2); const left = anchor === "middle" ? x - width / 2 : anchor === "end" ? x - width : x; return `<g ${extra}><rect x="${left}" y="${y - 17}" width="${width}" height="34" rx="17" fill="${fill}"/>${text(value, left + width / 2, y + 5.5, { size, weight: 600, anchor: "middle", fill: color, width: width - 8, max: 1 })}</g>`; };
const card = (width, height, inside = "", fill = C.card) => `<rect width="${width}" height="${height}" rx="20" fill="${fill}" stroke="${C.line}" stroke-width="1.5"/>${inside}`;
const envelope = (color, dark) => `<rect width="76" height="52" rx="8" fill="${C.card}" stroke="${dark}" stroke-width="2.5"/><path d="M4 6l34 25L72 6" fill="${color}" stroke="${dark}" stroke-width="2.5" stroke-linejoin="round"/>`;
const tick = (x, y, radius = 13) => `<circle cx="${x}" cy="${y}" r="${radius}" fill="${C.sage}"/><path d="M${x - radius * 0.45} ${y + radius * 0.05}l${radius * 0.33} ${radius * 0.36} ${radius * 0.6}-${radius * 0.72}" fill="none" stroke="${C.sageDeep}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`;

const pictures = {
  banner(t) {
    const chips = t.chips.map((label) => ({ label, width: widthOf(label, 15) + 42 }));
    let x = 96;
    let row = 0;
    const marks = chips.map(({ label, width }, index) => {
      if (x + width > 740) { x = 96; row += 1; }
      const mark = `<g transform="translate(${x} ${302 + row * 40})"><rect width="${width}" height="32" rx="16" fill="${[C.blueSoft, "#dfe7d8", "#f2dfdc"][index]}"/><circle cx="17" cy="16" r="5" fill="${[C.blue, C.sageDeep, C.roseDeep][index]}"/>${text(label, 30, 21, { size: 15, weight: 600 })}</g>`;
      x += width + 10;
      return mark;
    }).join("");
    const trip = "M770 250C830 150 930 150 1010 236";
    return svg(1280, 460, `S3aled. ${t.tagline}`, `${LOGO}${FLOAT}`, `${sheet(50, 60, 1180, 340)}
<path d="M690 400C760 250 900 190 1230 210V370a30 30 0 0 1-30 30Z" fill="${C.mist}" opacity=".55"/>
${logo(142, 156, 1.05)}${text("S3aled", 200, 180, { size: 84, serif: true })}
${text(t.tagline, 96, 240, { size: 25, width: 610, max: 2, fill: C.soft })}${marks}
<g transform="translate(735 214)" filter="url(#lift)">${screen(170, 118, `<g transform="translate(22 42) scale(.72)">${file(C.blue)}</g><g transform="translate(92 42) scale(.72)">${file(C.sageDeep)}</g>`)}</g>
<path d="${trip}" fill="none" stroke="${C.blueDeep}" stroke-width="3" stroke-linecap="round" stroke-dasharray="2 10" opacity=".55"/>
${[0, 1, 2].map((index) => `<g><g transform="translate(-15 -20) scale(.52)" filter="url(#lift)">${file([C.blue, C.roseDeep, C.sageDeep][index])}</g><animateMotion dur="6s" begin="-${index * 2}s" repeatCount="indefinite" path="${trip}"/></g>`).join("")}
<g transform="translate(962 226)"><g filter="url(#lift)">${drum(C.blue, C.blueDeep, 150, 212)}</g><g class="f" transform="translate(0 0)"><g transform="translate(51 92)">${lock(C.peach, C.ink)}</g></g></g>
<g transform="translate(1124 268)"><g class="f2" filter="url(#lift)">${person(C.sage, C.sageDeep)}</g></g>
<g transform="translate(1120 14) rotate(9)"><g class="f3" filter="url(#lift)">${file(C.blue, 'transform="scale(1.35)"')}</g></g>
<g transform="translate(14 336) rotate(-7)"><g class="f2" filter="url(#lift)"><g transform="scale(.8)">${folder(C.peach, "#d3b48d")}</g></g></g>
<g transform="translate(660 26) rotate(-8)"><g class="f" filter="url(#lift)">${file(C.roseDeep, 'transform="scale(.95)"')}</g></g>`);
  },
  flow(t) {
    const box = (x, name, note, art) => `<g transform="translate(${x} 128)">${art}${text(name, 85, 148, { size: 20, weight: 600, anchor: "middle", width: 230, max: 1 })}${text(note, 85, 172, { size: 15, anchor: "middle", width: 230, fill: C.soft })}</g>`;
    return svg(1100, 580, t.title, FLOAT, `${sheet(30, 26, 1040, 520)}${title(t.title, 72, 84, 900)}
${road("M262 186C350 132 400 132 470 178", C.blueDeep)}${road("M632 178C710 132 760 132 838 186", C.sageDeep)}
${text(t.direct, 550, 118, { size: 15, anchor: "middle", width: 270, fill: C.blueDeep, weight: 600 })}
${box(92, t.you, t.youNote, `<g filter="url(#lift)">${screen(170, 112, `<g transform="translate(24 38) scale(.82)">${file(C.blue)}</g><g transform="translate(98 44)"><g class="f"><g transform="scale(.9)">${lock(C.peach, C.ink)}</g></g></g>`)}</g>`)}
${box(465, t.storage, t.storageNote, `<g transform="translate(20 10)" filter="url(#lift)">${drum(C.blue, C.blueDeep, 130, 108)}</g>`)}
${box(838, t.them, t.themNote, `<g filter="url(#lift)">${screen(170, 112, `<g transform="translate(22 38)">${`<g transform="scale(.95)">${person(C.sage, C.sageDeep)}</g>`}</g><g transform="translate(98 40)"><g class="f2"><g transform="scale(.8)">${file(C.sageDeep)}</g></g></g>`)}</g>`)}
<path d="M177 350V430H390M550 350V398M923 350V430H710" fill="none" stroke="${C.roseDeep}" stroke-width="2.5" stroke-dasharray="5 7" opacity=".7"><animate attributeName="stroke-dashoffset" from="24" to="0" dur="1.6s" repeatCount="indefinite"/></path>
<g transform="translate(390 398)"><rect width="320" height="86" rx="20" fill="${C.card}" stroke="${C.line}" stroke-width="1.5" filter="url(#lift)"/><g transform="translate(46 44) scale(.62)" filter="url(#goo)"><circle cy="-22" r="15" fill="${C.blue}"/><circle cx="-22" cy="15" r="15" fill="${C.sage}"/><circle cx="22" cy="15" r="15" fill="${C.rose}"/></g>${text(t.server, 86, 36, { size: 21, serif: true })}${text(t.serverNote, 86, 58, { size: 13.5, width: 222, fill: C.soft })}</g>
${text(t.control, 550, 520, { size: 15, anchor: "middle", width: 600, max: 1, fill: C.roseDeep, weight: 600 })}`);
  },
  encryption(t) {
    const art = [
      `<g transform="translate(26 0) scale(1.25)">${file(C.blue)}</g>`,
      `<g transform="translate(30 10) scale(1.25)">${lock(C.peach, C.ink)}</g>`,
      `<g transform="translate(12 6)">${Array.from({ length: 12 }, (_, index) => `<rect class="b" style="animation-delay:-${(index * 0.37).toFixed(2)}s" x="${(index % 4) * 25}" y="${Math.floor(index / 4) * 28}" width="20" height="23" rx="5" fill="${[C.blue, C.blueDeep, C.mist, C.sage][(index * 7) % 4]}"/>`).join("")}</g>`,
      `<g transform="translate(-14 26)"><rect width="150" height="40" rx="20" fill="${C.card}" stroke="${C.line}" stroke-width="1.5"/><text x="16" y="26" font-family="${SANS}" font-size="14" fill="${C.soft}">…/miel-lune<tspan fill="${C.roseDeep}" font-weight="700" class="k">#k7Qx…</tspan></text></g>`,
    ];
    return svg(1100, 430, t.title, `.b{animation:b 4.4s ease-in-out infinite}@keyframes b{50%{opacity:.35}}.k{animation:k 3s ease-in-out infinite}@keyframes k{50%{fill:${C.blueDeep}}}`, `${sheet(30, 26, 1040, 372)}${title(t.title, 72, 84, 900)}
${[0, 1, 2].map((index) => road(`M${245 + index * 250} 186H${300 + index * 250}`, C.soft, { count: 1, seconds: 2.2, radius: 5 })).join("")}
${t.steps.map((step, index) => `<g transform="translate(${98 + index * 250} 134)"><g filter="url(#lift)">${art[index]}</g><g transform="translate(60 0)"><circle cy="148" r="14" fill="${C.ink}"/>${text(String(index + 1), 0, 153, { size: 14, fill: C.paper, weight: 700, anchor: "middle" })}${text(step, 0, 188, { size: 17, weight: 600, anchor: "middle", width: 210 })}${text(t.notes[index], 0, 234, { size: 14, anchor: "middle", width: 215, fill: C.soft })}</g></g>`).join("")}`);
  },
  resume(t) {
    const phases = [[t.sending, C.blueDeep, 0], [t.cut, C.roseDeep, 1], [t.resumed, C.blueDeep, 2], [t.done, C.sageDeep, 3]];
    const seconds = 12;
    const shows = [[0, 34], [34, 54], [54, 84], [84, 100]];
    return svg(1100, 300, `${t.title}. ${phases.map(([label]) => label).join(", ")}`, `.bar{animation:bar ${seconds}s linear infinite;transform-origin:0 0}@keyframes bar{0%{transform:scaleX(.03)}34%,54%{transform:scaleX(.62)}84%,100%{transform:scaleX(1)}}.cut{animation:cut ${seconds}s linear infinite;opacity:0}@keyframes cut{0%,33%{opacity:0}35%,53%{opacity:1}55%,100%{opacity:0}}.ride{animation:ride ${seconds}s linear infinite}@keyframes ride{0%{transform:translateX(27px)}34%,54%{transform:translateX(558px)}84%,100%{transform:translateX(900px)}}${shows.map(([from, to], index) => `.p${index}{opacity:${index === 3 ? 1 : 0};animation:p${index} ${seconds}s linear infinite}@keyframes p${index}{${from ? `0%,${from}%{opacity:0}${from + 1.5}%` : "0%"},${to - 1.5}%{opacity:1}${to}%,100%{opacity:${to === 100 ? 1 : 0}}}`).join("")}`, `${sheet(30, 40, 1040, 224)}${title(t.title, 72, 98, 900)}
<rect x="100" y="152" width="900" height="22" rx="11" fill="${C.blueSoft}"/><clipPath id="c"><rect x="100" y="152" width="900" height="22" rx="11"/></clipPath><g clip-path="url(#c)"><g transform="translate(100 152)"><rect class="bar" width="900" height="22" fill="${C.blue}"/></g></g>
<g transform="translate(76 116)"><g class="ride"><g transform="scale(.8)" filter="url(#lift)">${file(C.blueDeep)}</g></g></g>
<g class="cut" transform="translate(0 0)"><path d="M676 146l14 12-10 10 14 12" fill="none" stroke="${C.roseDeep}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/></g>
${phases.map(([label, color], index) => `<g class="p${index}">${text(label, 100, 222, { size: 20, weight: 600, fill: color, width: 880, max: 1 })}</g>`).join("")}`);
  },
  receive(t) {
    const lane = (y, name, note, color, dark, from, to, first) => `<g transform="translate(72 ${y})"><rect width="956" height="164" rx="22" fill="${C.card}" stroke="${C.line}" stroke-width="1.5"/>
${text(name, 28, 46, { size: 22, serif: true, width: 270, max: 1 })}${text(note, 28, 76, { size: 15.5, width: 270, max: 4, fill: C.soft })}
${road("M500 66H760", dark, { count: 3, seconds: 4.4 })}
<g transform="translate(424 26)">${person(color, dark)}</g>${text(from, 450, 122, { size: 15, weight: 600, anchor: "middle", width: 190 })}
<g transform="translate(604 34)"><g class="${first ? "f" : "f2"}" filter="url(#lift)"><g transform="scale(.8)">${file(dark)}</g></g></g>
<g transform="translate(786 24)">${first ? `<g transform="translate(-8 0)">${folder(C.peach, "#d3b48d")}</g>` : person(C.rose, C.roseDeep)}</g>${text(to, first ? 828 : 812, 122, { size: 15, weight: 600, anchor: "middle", width: 200 })}</g>`;
    return svg(1100, 510, t.title, FLOAT, `${sheet(30, 26, 1040, 450)}${title(t.title, 72, 84, 920)}${lane(112, t.request, t.requestNote, C.sage, C.sageDeep, t.anyone, t.you, true)}${lane(292, t.guest, t.guestNote, C.mist, C.blueDeep, t.anyone, t.recipient, false)}`);
  },
  storage(t) {
    const fill = (index) => `<clipPath id="t${index}"><path d="M0 18v118c0 10 30 18 70 18s70-8 70-18V18Z"/></clipPath><path d="M0 18v118c0 10 30 18 70 18s70-8 70-18V18Z" fill="${C.card}" stroke="${C.line}" stroke-width="1.5"/><g clip-path="url(#t${index})"><rect class="l${index}" y="18" width="140" height="140" fill="${[C.blue, C.sage, C.peach][index]}"/></g><ellipse cx="70" cy="18" rx="70" ry="18" fill="${C.card}" stroke="${C.line}" stroke-width="1.5"/>`;
    return svg(1100, 460, t.title, `.l0,.l1,.l2{animation:11s ease-in-out infinite}.l0{animation-name:l0}.l1{animation-name:l1}.l2{animation-name:l2;transform:translateY(118px)}@keyframes l0{0%{transform:translateY(95px)}35%,100%{transform:translateY(12px)}}@keyframes l1{0%,35%{transform:translateY(118px)}75%,100%{transform:translateY(12px)}}@keyframes l2{0%,75%{transform:translateY(130px)}100%{transform:translateY(90px)}}.q{animation:q 11s linear infinite}@keyframes q{0%,34%{transform:none}38%,74%{transform:translateX(270px)}78%,99%{transform:translateX(540px)}100%{transform:none}}`, `${sheet(30, 40, 1040, 386)}${title(t.title, 72, 94, 940)}
<g transform="translate(256 122)"><g class="q"><g filter="url(#lift)" transform="scale(.8)">${file(C.blueDeep)}</g></g></g>
${t.names.map((name, index) => `<g transform="translate(${210 + index * 270} 176)">${fill(index)}${text(name, 70, 184, { size: 18, weight: 600, anchor: "middle", width: 220, max: 1 })}${text(t.notes[index], 70, 206, { size: 14, anchor: "middle", width: 220, max: 1, fill: C.soft })}</g>`).join("")}
${text(t.rule, 550, 406, { size: 15, anchor: "middle", width: 900, max: 1, fill: C.blueDeep, weight: 600 })}`);
  },
  install(t) {
    const art = [
      `<g transform="translate(14 6)">${screen(110, 74)}<path d="M38 74h34l6 16H32Z" fill="${C.mist}"/></g>`,
      `${[0, 1, 2].map((index) => `<g transform="translate(16 ${index * 32})"><rect width="106" height="26" rx="7" fill="${[C.blue, C.sage, C.rose][index]}"/><circle class="w" style="animation-delay:-${index * 0.7}s" cx="90" cy="13" r="4.5" fill="${C.card}"/><path d="M14 13h34" stroke="${C.card}" stroke-width="4" stroke-linecap="round"/></g>`).join("")}`,
      `<g transform="translate(24 0)"><rect width="90" height="92" rx="12" fill="${C.peach}"/>${[0, 1, 2].map((index) => `<rect x="${13 + index * 23}" y="14" width="18" height="50" rx="4" fill="${C.card}"/>`).join("")}<circle class="w" cx="22" cy="78" r="4.5" fill="${C.sageDeep}"/></g>`,
      `<g transform="translate(14 6)">${screen(110, 84, `<path d="M16 44l10 9-10 9" fill="none" stroke="${C.blueDeep}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/><path class="w" d="M36 63h26" stroke="${C.ink}" stroke-width="4" stroke-linecap="round"/>`)}</g>`,
    ];
    return svg(1100, 370, t.title, `.w{animation:w 2.4s ease-in-out infinite}@keyframes w{50%{opacity:.25}}${FLOAT}`, `${sheet(30, 40, 1040, 296)}${title(t.title, 72, 98, 920)}
${t.names.map((name, index) => `<g transform="translate(${72 + index * 243} 132)"><rect width="226" height="178" rx="22" fill="${C.card}" stroke="${C.line}" stroke-width="1.5"/><g transform="translate(44 ${index % 2 ? -8 : -18})"><g class="${["f", "f2", "f3", "f"][index]}" filter="url(#lift)">${art[index]}</g></g>${text(name, 113, 124, { size: 18, weight: 600, anchor: "middle", width: 206, max: 1 })}${text(t.notes[index], 113, 147, { size: 14, anchor: "middle", width: 200, fill: C.soft })}</g>`).join("")}`);
  },
  limits(t) {
    const tones = [[C.mist, C.blueDeep], [C.sage, C.sageDeep], [C.peach, "#94703f"], [C.rose, C.roseDeep]];
    return svg(1100, 420, t.title, `.g{animation:g 7s ease-in-out infinite;transform-origin:0 0}@keyframes g{0%,12%{transform:scaleX(.12)}55%,100%{transform:scaleX(1)}}`, `${sheet(30, 26, 1040, 362)}${title(t.title, 72, 84, 920)}
${t.names.map((name, index) => { const width = 600 - index * 135; return `<g transform="translate(72 ${116 + index * 60})">${text(name, 0, 28, { size: 18, weight: 600, width: 300, max: 1 })}<rect x="320" y="6" width="${width}" height="34" rx="17" fill="${tones[index][0]}" opacity=".45"/><clipPath id="g${index}"><rect x="320" y="6" width="${width}" height="34" rx="17"/></clipPath><g clip-path="url(#g${index})"><g transform="translate(320 6)"><rect class="g" style="animation-delay:-${index * 0.4}s" width="${width}" height="34" fill="${tones[index][0]}"/></g></g>${text(t.values[index], 320 + width + 16, 29, { size: 15, weight: 600, fill: tones[index][1], width: 300, max: 1 })}</g>`; }).join("")}
${text(t.rule, 550, 368, { size: 15, anchor: "middle", width: 940, max: 1, fill: C.blueDeep, weight: 600 })}`);
  },
  backup(t) {
    return svg(1100, 400, t.title, FLOAT, `${sheet(30, 26, 1040, 342)}${title(t.title, 72, 84, 920)}
${road("M286 184H452", C.blueDeep, { count: 2, seconds: 3.4 })}${road("M636 184H806", C.sageDeep, { count: 2, seconds: 3.4 })}
<g transform="translate(142 130)" filter="url(#lift)">${drum(C.blue, C.blueDeep, 110, 104)}</g>
<g transform="translate(496 128)"><g filter="url(#lift)"><g transform="scale(1.45)">${file(C.sageDeep)}</g></g><g transform="translate(56 58)"><g class="f">${lock(C.peach, C.ink)}</g></g></g>
<g transform="translate(850 142)"><g filter="url(#lift)">${folder(C.sage, C.sageDeep)}</g></g>
${t.steps.map((step, index) => `${text(step, 197 + index * 350, 268, { size: 18, weight: 600, anchor: "middle", width: 290, max: 1 })}${text(t.notes[index], 197 + index * 350, 292, { size: 14.5, anchor: "middle", width: 290, fill: C.soft })}`).join("")}
${text(t.rule, 550, 350, { size: 15, anchor: "middle", width: 940, max: 1, fill: C.roseDeep, weight: 600 })}`);
  },
  status(t) {
    const rows = t.done.length;
    return svg(1100, 192 + rows * 40, t.title, `.n{animation:n 2.6s ease-in-out infinite}@keyframes n{50%{opacity:.3}}${LOGO}`, `${sheet(30, 26, 1040, 136 + rows * 40)}${title(t.title, 72, 84, 780)}<g>${logo(1012, 44, 0.8)}</g>
${[[t.done, t.doneTitle, C.sage, C.sageDeep, 72], [t.next, t.nextTitle, C.peach, "#94703f", 566]].map(([list, name, color, dark, x], column) => `<g transform="translate(${x} 0)">${text(name, 0, 126, { size: 15, weight: 700, fill: dark, width: 440, max: 1 })}${list.map((item, index) => `<g transform="translate(0 ${148 + index * 40})"><circle cx="11" cy="11" r="11" fill="${color}"/>${column ? `<circle class="n" style="animation-delay:-${index * 0.5}s" cx="11" cy="11" r="4.5" fill="${dark}"/>` : `<path d="M6 11.500l3.500 3.500 6.500-7.500" fill="none" stroke="${dark}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>`}${text(item, 34, 17, { size: 16.5, width: 430, max: 1 })}</g>`).join("")}</g>`).join("")}`);
  },
  licence(t) {
    const tones = [[C.sage, C.sageDeep, "✓"], [C.mist, C.blueDeep, "✉"], [C.peach, "#94703f", "✉"], [C.rose, C.roseDeep, "✉"]];
    let y = 122;
    const body = t.groups.map((group, index) => {
      const [color, dark, mark] = tones[index];
      const start = y;
      const rows = group.rows.map(([use, rule]) => {
        const row = `<g transform="translate(72 ${y + 46})">${index || y > start ? `<path d="M22 0H934" stroke="${C.line}"/>` : ""}${text(use, 24, 28, { size: 16.5, width: 560, max: 1 })}<circle cx="628" cy="22" r="11" fill="${color}"/>${text(mark, 628, 27, { size: 13, anchor: "middle", fill: dark, weight: 700 })}${text(rule, 650, 28, { size: 15.5, width: 286, max: 1, fill: dark, weight: 600 })}</g>`;
        y += 43;
        return row;
      }).join("");
      const height = y - start + 46;
      y += 64;
      return `<rect x="72" y="${start}" width="956" height="${height}" rx="20" fill="${C.card}" stroke="${C.line}" stroke-width="1.5"/><path d="M72 ${start + 46}V${start + 20}a20 20 0 0 1 20-20H1008a20 20 0 0 1 20 20V${start + 46}Z" fill="${color}" opacity=".55"/>${text(group.name, 96, start + 30, { size: 17.5, weight: 700, width: 900, max: 1 })}${rows}`;
    }).join("");
    return svg(1100, y + 44, t.title, LOGO, `${sheet(30, 26, 1040, y - 8)}${title(t.title, 72, 88, 780)}<g>${logo(1012, 40, 0.8)}</g>${body}`);
  },
  settingsMap(t) {
    const tones = [[C.mist, C.blueDeep], [C.sage, C.sageDeep], [C.peach, "#94703f"], [C.rose, C.roseDeep], [C.blueSoft, C.blueDeep]];
    const seconds = 20;
    const step = 100 / t.groups.length;
    const moves = t.groups.map((_, index) => `${index ? `${(index * step).toFixed(1)}%,` : "0%,"}${((index + 1) * step - 3).toFixed(1)}%{transform:translateX(${index * 142}px)}`).join("");
    const phases = t.groups.map((_, index) => {
      const from = index * step;
      const to = from + step;
      return `.g${index}{opacity:${index ? 0 : 1};animation:g${index} ${seconds}s linear infinite}@keyframes g${index}{${index ? `0%,${(from - 1.5).toFixed(1)}%{opacity:0}${from.toFixed(1)}%` : "0%"},${(to - 3).toFixed(1)}%{opacity:1}${(to - 1.5).toFixed(1)}%,100%{opacity:${index ? 0 : 0}}${index ? "" : "99%{opacity:0}"}}`;
    }).join("");
    const control = (index, dark) => [
      `<rect y="8" width="150" height="10" rx="5" fill="${C.line}"/><rect x="344" width="48" height="26" rx="13" fill="${dark}"/><circle class="sw" cx="379" cy="13" r="9" fill="${C.card}"/>`,
      `<rect width="120" height="10" rx="5" fill="${C.line}"/><rect y="26" width="392" height="8" rx="4" fill="${C.line}"/><clipPath id="k${index}"><rect y="16" width="392" height="28" rx="4"/></clipPath><g clip-path="url(#k${index})"><g class="sl"><rect x="-392" y="26" width="392" height="8" rx="4" fill="${dark}"/><circle cy="30" r="10" fill="${C.card}" stroke="${dark}" stroke-width="4"/></g></g>`,
      `<rect y="12" width="130" height="10" rx="5" fill="${C.line}"/>${[0, 1, 2].map((item) => `<rect x="${260 + item * 46}" width="40" height="32" rx="9" fill="${item === index % 3 ? dark : C.paper}" stroke="${C.line}" stroke-width="1.5"/>`).join("")}`,
    ];
    return svg(1100, 640, `${t.title}. ${t.groups.map((group) => `${group.name}: ${group.pages.map(([name]) => name).join(", ")}`).join(". ")}`, `.tab{animation:tab ${seconds}s ease-in-out infinite}@keyframes tab{${moves}}${phases}.sw{animation:sw 4s ease-in-out infinite}@keyframes sw{0%,40%,100%{transform:none}55%,85%{transform:translateX(-22px)}}.sl{animation:sl 5s ease-in-out infinite;transform:translateX(250px)}@keyframes sl{0%,100%{transform:translateX(250px)}50%{transform:translateX(130px)}}`, `${sheet(30, 26, 1040, 580)}${title(t.title, 72, 84, 900)}
<g transform="translate(72 112)"><g filter="url(#lift)">${screen(956, 454)}</g>
<rect x="22" y="44" width="716" height="46" rx="14" fill="${C.paper}"/><g class="tab"><rect x="25" y="47" width="142" height="40" rx="12" fill="${C.ink}"/></g>
${t.groups.map((group, index) => `${text(group.name, 96 + index * 142, 73, { size: 16, weight: 600, anchor: "middle", width: 128, max: 1, fill: C.soft })}<g class="g${index}">${text(group.name, 96 + index * 142, 73, { size: 16, weight: 600, anchor: "middle", width: 128, max: 1, fill: C.paper })}</g>`).join("")}
<rect x="754" y="44" width="180" height="46" rx="14" fill="${C.card}" stroke="${C.line}" stroke-width="1.5"/><circle cx="777" cy="65" r="7" fill="none" stroke="${C.soft}" stroke-width="2.4"/><path d="M782 70l6 6" stroke="${C.soft}" stroke-width="2.4" stroke-linecap="round"/>${text(t.search, 797, 72, { size: 13.5, width: 128, max: 1, fill: C.soft })}
${t.groups.map((group, index) => `<g class="g${index}">${group.pages.map(([name, hint], row) => `<g transform="translate(22 ${108 + row * 55})"><rect width="430" height="48" rx="13" fill="${row ? "none" : tones[index][0]}" opacity="${row ? 1 : 0.6}"/><circle cx="25" cy="24" r="6" fill="${tones[index][1]}"/>${text(name, 46, 21, { size: 16, weight: 600, width: 370, max: 1 })}${text(hint, 46, 39, { size: 13, width: 370, max: 1, fill: C.soft })}</g>`).join("")}
<g transform="translate(486 108)"><rect width="448" height="322" rx="18" fill="${C.paper}" stroke="${C.line}" stroke-width="1.5"/><path d="M0 18a18 18 0 0 1 18-18H430a18 18 0 0 1 18 18V26H0Z" fill="${tones[index][0]}"/>${text(group.pages[0][0], 28, 66, { size: 25, serif: true, width: 390, max: 1 })}${text(group.hint, 28, 94, { size: 15, width: 390, max: 1, fill: C.soft })}${control(index, tones[index][1]).map((item, row) => `<g transform="translate(28 ${134 + row * 62})">${item}</g>`).join("")}</g></g>`).join("")}</g>`);
  },
  settingsOrder(t) {
    const tones = [[C.mist, C.blueDeep], [C.sage, C.sageDeep], [C.peach, "#94703f"], [C.rose, C.roseDeep]];
    const art = [
      `<g transform="translate(8 0)">${[0, 1, 2].map((index) => `<g transform="translate(0 ${index * 25})"><rect width="90" height="20" rx="6" fill="${[C.blue, C.sage, C.rose][index]}"/><path d="M12 10h28" stroke="${C.card}" stroke-width="3.5" stroke-linecap="round"/><circle cx="76" cy="10" r="3.500" fill="${C.card}"/></g>`).join("")}</g>`,
      `<g transform="translate(-2 6)"><g transform="translate(0 4) scale(.85)">${person(C.mist, C.blue)}</g><g transform="translate(64 4) scale(.85)">${person(C.rose, C.roseDeep)}</g><g transform="translate(29 0)">${person(C.sage, C.sageDeep)}</g></g>`,
      `<g transform="translate(24 2) scale(1.06)">${person(C.peach, "#c39c68")}</g>`,
      `<g transform="translate(24 0)">${file(C.roseDeep)}</g>`,
    ];
    return svg(1100, 440, `${t.title}. ${t.what}: ${t.steps.map((step, index) => `${step}, ${t.values[index]}`).join("; ")}. ${t.rule}`, `${FLOAT}.v{animation:v 8s ease-in-out infinite}@keyframes v{0%,18%,100%{transform:none}6%{transform:scale(1.12)}}`, `${sheet(30, 26, 1040, 382)}${title(t.title, 72, 84, 900)}${text(t.what, 72, 112, { size: 16, width: 900, max: 1, fill: C.soft })}
${[0, 1, 2].map((index) => road(`M${286 + index * 243} 236H${309 + index * 243}`, C.soft, { count: 1, seconds: 1.6, radius: 4.5 })).join("")}
${t.steps.map((step, index) => `<g transform="translate(${72 + index * 243} 142)"><rect width="211" height="200" rx="22" fill="${C.card}" stroke="${C.line}" stroke-width="1.5"/><g transform="translate(52 -10)"><g class="${["f", "f2", "f3", "f"][index]}" filter="url(#lift)">${art[index]}</g></g>${text(step, 105, 102, { size: 17, weight: 600, anchor: "middle", width: 194, max: 1 })}${text(t.notes[index], 105, 123, { size: 13.5, anchor: "middle", width: 194, max: 1, fill: C.soft })}<g transform="translate(105 162)"><g class="v" style="animation-delay:${index * 2}s"><rect x="-56" y="-18" width="112" height="36" rx="18" fill="${tones[index][0]}"/>${text(t.values[index], 0, 6, { size: 17, weight: 700, anchor: "middle", width: 100, max: 1, fill: C.ink })}</g></g></g>`).join("")}
${text(t.rule, 550, 380, { size: 15, anchor: "middle", width: 940, max: 1, fill: C.blueDeep, weight: 600 })}`);
  },
  settingsSearch(t) {
    const seconds = 10;
    const typed = Math.round(widthOf(t.typed, 20));
    const steps = [...t.typed].length;
    return svg(1100, 480, `${t.title}. ${t.results.map((row) => row.join(", ")).join(". ")}`, `.ty{animation:ty ${seconds}s steps(${steps}) infinite}@keyframes ty{0%,6%{transform:translateX(-${typed}px)}22%,100%{transform:none}}.ca{animation:ca ${seconds}s steps(${steps}) infinite}@keyframes ca{0%,6%{transform:translateX(-${typed}px)}22%,100%{transform:none}}.r0,.r1{animation:rr ${seconds}s ease-out infinite}.r1{animation-name:rs}@keyframes rr{0%,22%{opacity:0;transform:translateY(-8px)}27%,100%{opacity:1;transform:none}}@keyframes rs{0%,25%{opacity:0;transform:translateY(-8px)}30%,100%{opacity:1;transform:none}}.pick{animation:pick ${seconds}s linear infinite}@keyframes pick{0%,44%{opacity:0}47%,100%{opacity:1}}.mouse{animation:mouse ${seconds}s ease-in-out infinite}@keyframes mouse{0%,30%{transform:translate(90px,56px)}44%,49%{transform:none}47%{transform:scale(.86)}60%,100%{transform:translate(40px,60px)}}.go{animation:go ${seconds}s ease-out infinite}@keyframes go{0%,50%{opacity:.25}56%,100%{opacity:1}}.hit{animation:hit ${seconds}s ease-in-out infinite}@keyframes hit{0%,55%{opacity:0}60%{opacity:1}68%{opacity:.35}76%,96%{opacity:1}100%{opacity:0}}`, `${sheet(30, 26, 1040, 420)}${title(t.title, 72, 84, 900)}
<g transform="translate(72 122)"><rect width="440" height="58" rx="16" fill="${C.card}" stroke="${C.blue}" stroke-width="2.5" filter="url(#lift)"/><circle cx="31" cy="27" r="9" fill="none" stroke="${C.soft}" stroke-width="3"/><path d="M38 34l8 8" stroke="${C.soft}" stroke-width="3" stroke-linecap="round"/><clipPath id="s"><rect x="62" y="8" width="280" height="42"/></clipPath><g clip-path="url(#s)"><clipPath id="s2"><rect class="ty" x="62" y="8" width="${typed}" height="42"/></clipPath><g clip-path="url(#s2)">${text(t.typed, 62, 36, { size: 20, extra: `textLength="${typed}"` })}</g><rect class="ca" x="${62 + typed}" y="17" width="2.5" height="25" fill="${C.blueDeep}"/></g><rect x="364" y="14" width="60" height="30" rx="8" fill="${C.paper}" stroke="${C.line}" stroke-width="1.5"/>${text("Ctrl K", 394, 34, { size: 13.5, weight: 600, anchor: "middle", fill: C.soft })}
<rect y="74" width="440" height="${24 + t.results.length * 80}" rx="18" fill="${C.card}" stroke="${C.line}" stroke-width="1.5"/>
${t.results.map(([name, where], index) => `<g class="r${index}"><g transform="translate(12 ${86 + index * 80})">${index ? `<rect class="pick" width="416" height="72" rx="13" fill="${C.blueSoft}"/>` : ""}${text(name, 20, 31, { size: 18, weight: 600, width: 370, max: 1 })}${text(where, 20, 54, { size: 14, width: 370, max: 1, fill: C.soft })}</g></g>`).join("")}</g>
${road("M530 300H588", C.blueDeep, { count: 1, seconds: 1.8, radius: 5 })}
<g transform="translate(606 122)"><g class="go"><g filter="url(#lift)">${screen(422, 280)}</g>${text(t.page, 26, 66, { size: 22, serif: true, width: 370, max: 1 })}
${t.fields.map((field, index) => `<g transform="translate(26 ${90 + index * 58})">${index ? "" : `<rect class="hit" x="-10" y="-4" width="390" height="56" rx="13" fill="${C.peach}" opacity=".7"/>`}${text(field, 4, 30, { size: 15.5, weight: 600, width: 230, max: 1 })}<rect x="258" y="7" width="108" height="34" rx="9" fill="${C.paper}" stroke="${C.line}" stroke-width="1.5"/><rect x="272" y="20" width="${[52, 38, 26][index]}" height="8" rx="4" fill="${C.soft}" opacity=".5"/></g>`).join("")}</g></g>
<g transform="translate(410 330)"><g class="mouse"><path d="M0 0v30l8-7 6 13 6-3-6-12h11Z" fill="${C.ink}" stroke="${C.card}" stroke-width="2" stroke-linejoin="round"/></g></g>`);
  },
  settingsLock(t) {
    const seconds = 10;
    const state = (value, line, action, locked) => `<rect x="26" y="78" width="428" height="46" rx="11" fill="${locked ? C.paper : C.card}" stroke="${locked ? C.line : C.blue}" stroke-width="${locked ? 1.5 : 2.5}"/>${text(value, 44, 108, { size: 18, width: 380, max: 1, fill: locked ? C.soft : C.ink })}<g transform="translate(26 146)"><g transform="scale(.42)">${locked ? lock(C.peach, C.ink) : `<path d="M11 22v-8a13 13 0 0 1 25-5" fill="none" stroke="${C.sageDeep}" stroke-width="6" stroke-linecap="round"/><rect y="20" width="48" height="38" rx="9" fill="${C.sage}"/><circle cx="24" cy="39" r="5" fill="${C.sageDeep}"/>`}</g>${text(line, 32, 19, { size: 14.5, width: 390, max: 1, fill: C.soft })}</g><g transform="translate(26 186)"><rect width="${widthOf(action, 15) + 40}" height="38" rx="19" fill="${locked ? C.ink : C.blueSoft}"/>${text(action, 20, 25, { size: 15, weight: 600, fill: locked ? C.paper : C.ink })}</g>`;
    return svg(1100, 470, `${t.title}. ${t.from}. ${t.take}. ${t.mine}. ${t.back}.`, `.a{animation:a ${seconds}s linear infinite}@keyframes a{0%,46%{opacity:1}50%,94%{opacity:0}98%,100%{opacity:1}}.b{opacity:0;animation:b ${seconds}s linear infinite}@keyframes b{0%,46%{opacity:0}50%,94%{opacity:1}98%,100%{opacity:0}}.mouse{animation:mouse ${seconds}s ease-in-out infinite}@keyframes mouse{0%,22%{transform:translate(200px,-8px)}38%,54%{transform:none}46%{transform:scale(.86)}70%{transform:translate(200px,-8px)}86%,93%{transform:none}94%{transform:scale(.86)}100%{transform:translate(200px,-8px)}}${FLOAT}`, `${sheet(30, 26, 1040, 410)}${title(t.title, 72, 84, 900)}
<g transform="translate(84 136)"><g class="f" filter="url(#lift)"><rect width="330" height="196" rx="18" fill="${C.ink}"/>${text(".env", 26, 40, { size: 17, weight: 600, fill: C.peach })}<g font-family="Consolas,Menlo,'DejaVu Sans Mono',monospace" font-size="16"><text x="26" y="82" fill="${C.mist}" opacity=".6">PUBLIC_URL=https://…</text><rect x="14" y="98" width="302" height="34" rx="9" fill="${C.card}" opacity=".12"/><text x="26" y="121" fill="${C.sage}">APP_NAME=<tspan fill="${C.card}">${esc(t.server)}</tspan></text><text x="26" y="160" fill="${C.mist}" opacity=".6">CURRENCY=EUR</text></g></g></g>
${road("M434 240H532", C.blueDeep, { count: 2, seconds: 2.6, radius: 5 })}
<g transform="translate(548 120)"><g filter="url(#lift)">${screen(480, 248)}</g>${text(t.field, 26, 62, { size: 16, weight: 600, width: 420, max: 1 })}<g class="a">${state(t.server, t.from, t.take, true)}</g><g class="b">${state(t.own, t.mine, t.back, false)}</g><g transform="translate(128 210)"><g class="mouse"><path d="M0 0v30l8-7 6 13 6-3-6-12h11Z" fill="${C.ink}" stroke="${C.card}" stroke-width="2" stroke-linejoin="round"/></g></g></g>
${text(t.note, 550, 410, { size: 15, anchor: "middle", width: 940, max: 1, fill: C.blueDeep, weight: 600 })}`);
  },
  settingsHero(t) {
    const seconds = 12;
    const tones = [["#dfe7d8", C.sageDeep], [C.mist, C.blueDeep], [C.rose, C.roseDeep], [C.peach, "#94703f"], [C.mist, C.blueDeep], ["#dfe7d8", C.sageDeep]];
    const stroke = (index, extra = "") => `fill="none" stroke="${tones[index][1]}" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round" ${extra}`;
    const icons = [
      `<circle cx="26" cy="19" r="9" fill="${C.sageDeep}"/><path d="M8 50c0-24 36-24 36 0Z" fill="${C.sageDeep}"/><circle cx="46" cy="22" r="7" fill="${C.sage}"/><path d="M47 34c10 0 13 7 13 16H49c0-7-1-12-5-15Z" fill="${C.sage}"/>`,
      `<path d="M35 6 14 34h15l-5 22 22-29H31Z" fill="${C.blueDeep}"/>`,
      `<g transform="translate(6 6) scale(.6)">${drum(C.rose, C.roseDeep, 84, 84)}</g>`,
      `<path d="M8 32h14c12 0 10-16 22-16h8M22 32c12 0 10 16 22 16h8M46 9l7 7-7 7M46 41l7 7-7 7" ${stroke(3)}/>`,
      `<path d="M8 54V24L32 8l24 16v30Z" fill="${C.blue}"/><path d="M4 26 32 7l28 19" ${stroke(4)}/><rect x="25" y="36" width="14" height="18" rx="3" fill="${C.card}"/>`,
      `<g transform="translate(3 12) scale(.76)">${envelope(C.sage, C.sageDeep)}</g>`,
    ];
    const each = 100 / t.tiles.length;
    return svg(1100, 470, `${t.title}. ${t.sub}. ${t.tiles.join(", ")}`, `.lit{opacity:0;animation:lit ${seconds}s linear infinite}@keyframes lit{0%{opacity:0}3%,${(each - 1).toFixed(1)}%{opacity:1}${(each + 3).toFixed(1)}%,100%{opacity:0}}.hop{animation:hop ${seconds}s ease-in-out infinite}@keyframes hop{0%{transform:none}5%{transform:translateY(-7px)}10%,100%{transform:none}}`, `${sheet(30, 26, 1040, 410)}${title(t.title, 72, 88, 956)}${text(t.sub, 72, 122, { size: 18, width: 956, max: 1, fill: C.soft })}
${t.tiles.map((name, index) => { const delay = `style="animation-delay:${(index * seconds / t.tiles.length - seconds).toFixed(1)}s"`; return `<g transform="translate(${72 + (index % 3) * 324} ${152 + Math.floor(index / 3) * 126})"><g filter="url(#lift)">${card(308, 108)}</g><rect class="lit" ${delay} x="1.500" y="1.500" width="305" height="105" rx="19" fill="none" stroke="${tones[index][1]}" stroke-width="3.5"/><rect x="18" y="18" width="72" height="72" rx="18" fill="${tones[index][0]}"/><g transform="translate(22 22)"><g class="hop" ${delay}>${icons[index]}</g></g>${text(name, 108, 61, { size: 20, weight: 600, width: 184, max: 1 })}</g>`; }).join("")}`);
  },
  settingsProfiles(t) {
    const seconds = 9;
    const dots = [[C.mist, C.blueDeep], [C.sage, C.sageDeep], [C.rose, C.roseDeep]];
    const change = (x, y, anchor) => `<g class="old">${pill(t.before, x, y, C.mist, { anchor, size: 17 })}</g><g class="new">${pill(t.after, x, y, C.sage, { anchor, size: 17 })}</g>`;
    return svg(1100, 520, `${t.title}. ${t.profile}. ${t.rule}`, `${phase("old", seconds, 0, 40)}${phase("new", seconds, 38, 98, 1)}.kn{animation:kn ${seconds}s ease-in-out infinite;transform:translateX(330px)}@keyframes kn{0%,28%{transform:translateX(70px)}40%,94%{transform:translateX(330px)}100%{transform:translateX(70px)}}${FLOAT}.mouse{animation:mo ${seconds}s ease-in-out infinite;transform:translate(330px,0)}@keyframes mo{0%,8%{transform:translate(170px,60px)}22%,28%{transform:translate(70px,0)}40%,50%{transform:translate(330px,0)}70%,100%{transform:translate(200px,70px)}}`, `${sheet(30, 26, 1040, 460)}${title(t.title, 72, 84, 900)}
<g transform="translate(72 118)" ><g filter="url(#lift)">${card(478, 304)}</g><path d="M0 20a20 20 0 0 1 20-20H458a20 20 0 0 1 20 20V60H0Z" fill="${C.sage}" opacity=".6"/>${text(t.profile, 28, 39, { size: 21, serif: true, width: 420, max: 1 })}
${text(t.size, 28, 96, { size: 16, weight: 600, width: 290, max: 1 })}${change(450, 91, "end")}
<rect x="28" y="124" width="400" height="10" rx="5" fill="${C.line}"/><clipPath id="pf"><rect x="28" y="124" width="400" height="10" rx="5"/></clipPath><g clip-path="url(#pf)"><g transform="translate(28 0)"><g class="kn"><rect x="-420" y="124" width="420" height="10" fill="${C.sageDeep}"/></g></g></g><g transform="translate(28 129)"><g class="kn"><circle r="12" fill="${C.card}" stroke="${C.sageDeep}" stroke-width="5"/></g></g>
${t.rows.map(([name, value], index) => `<path d="M28 ${160 + index * 46}H450" stroke="${C.line}"/>${text(name, 28, 190 + index * 46, { size: 15.5, width: 270, max: 1 })}${text(value, 450, 190 + index * 46, { size: 15.5, weight: 600, anchor: "end", width: 150, max: 1, fill: C.sageDeep })}`).join("")}
<g transform="translate(28 128)"><g class="mouse"><path d="M0 0v30l8-7 6 13 6-3-6-12h11Z" fill="${C.ink}" stroke="${C.card}" stroke-width="2" stroke-linejoin="round"/></g></g></g>
${[0, 1, 2].map((index) => road(`M566 270C640 270 630 ${166 + index * 104} 706 ${166 + index * 104}`, index === 2 ? C.soft : C.sageDeep, { count: index === 2 ? 0 : 2, seconds: 3, radius: 5 })).join("")}
${t.people.map((name, index) => `<g transform="translate(720 ${120 + index * 104})"><g filter="url(#lift)">${card(308, 90)}</g><g transform="translate(20 12)">${person(...dots[index])}</g>${text(name, 92, index === 2 ? 44 : 53, { size: 19, weight: 600, width: 90, max: 1 })}${index === 2 ? `${text(t.exception, 92, 66, { size: 14, width: 120, max: 1, fill: C.soft })}${pill(t.kept, 288, 45, C.peach, { anchor: "end", size: 17 })}` : change(288, 45, "end")}</g>`).join("")}
${text(t.rule, 550, 460, { size: 15, anchor: "middle", width: 940, max: 1, fill: C.blueDeep, weight: 600 })}`);
  },
  settingsAutomations(t) {
    const seconds = 9;
    return svg(1100, 580, `${t.title} ${t.condition} ${t.test}: ${t.action}. ${t.more.map((row) => row.join(": ")).join(". ")}`, `.lv{animation:lv ${seconds}s ease-in-out infinite;transform:translateY(26px)}@keyframes lv{0%,6%{transform:translateY(96px)}42%,92%{transform:translateY(26px)}100%{transform:translateY(96px)}}.hot{animation:hot ${seconds}s linear infinite}@keyframes hot{0%,38%{opacity:0}42%,92%{opacity:1}97%,100%{opacity:0}}.run{animation:run ${seconds}s ease-in-out infinite;opacity:0}@keyframes run{0%,42%{transform:none;opacity:0}44%{opacity:1}54%{transform:translateX(112px);opacity:1}56%,100%{transform:translateX(112px);opacity:0}}.act{animation:act ${seconds}s linear infinite}@keyframes act{0%,54%{opacity:0}57%,92%{opacity:1}97%,100%{opacity:0}}.fly{animation:fly ${seconds}s ease-in-out infinite;transform:translate(150px,0)}@keyframes fly{0%,58%{transform:none;opacity:0}61%{transform:none;opacity:1}76%,92%{transform:translate(150px,0);opacity:1}97%,100%{transform:translate(150px,0);opacity:0}}.say{animation:say ${seconds}s ease-out infinite}@keyframes say{0%,76%{opacity:0;transform:translateY(8px)}80%,92%{opacity:1;transform:none}97%,100%{opacity:0}}${FLOAT}`, `${sheet(30, 26, 1040, 520)}${title(t.title, 72, 84, 900)}
<g transform="translate(72 116)"><g filter="url(#lift)">${card(352, 226)}</g><rect class="hot" x="1.500" y="1.500" width="349" height="223" rx="19" fill="none" stroke="${C.blueDeep}" stroke-width="3"/>${pill(t.when, 26, 40, C.mist, { anchor: "start", color: C.blueDeep })}
<g transform="translate(34 78)"><clipPath id="au"><path d="M0 14v90c0 8 22 14 50 14s50-6 50-14V14Z"/></clipPath><path d="M0 14v90c0 8 22 14 50 14s50-6 50-14V14Z" fill="${C.paper}" stroke="${C.line}" stroke-width="1.5"/><g clip-path="url(#au)"><rect class="lv" width="100" height="120" fill="${C.blue}"/><g class="hot"><rect class="lv" width="100" height="120" fill="${C.roseDeep}" opacity=".75"/></g></g><ellipse cx="50" cy="14" rx="50" ry="14" fill="${C.card}" stroke="${C.line}" stroke-width="1.5"/><path d="M-8 38H108" stroke="${C.ink}" stroke-width="2" stroke-dasharray="5 5"/></g>
${text(t.condition, 164, 124, { size: 19, weight: 600, width: 170, max: 2 })}${text(t.test, 164, 172, { size: 17, width: 170, max: 1, fill: C.blueDeep, weight: 600 })}</g>
<path d="M438 230H554" stroke="${C.soft}" stroke-width="3" stroke-linecap="round" stroke-dasharray="2 9" opacity=".6"/><g transform="translate(440 230)"><g class="run"><circle r="9" fill="${C.roseDeep}"/></g></g>
<g transform="translate(568 116)"><g filter="url(#lift)">${card(460, 226)}</g><rect class="act" x="1.500" y="1.500" width="457" height="223" rx="19" fill="none" stroke="${C.sageDeep}" stroke-width="3"/>${pill(t.then, 26, 40, "#dfe7d8", { anchor: "start", color: C.sageDeep })}${text(t.action, 26, 92, { size: 19, weight: 600, width: 300, max: 1 })}
<g transform="translate(52 122)"><g class="fly" filter="url(#lift)">${envelope(C.sage, C.sageDeep)}</g></g><g transform="translate(330 96)"><g transform="scale(1.1)">${person(C.peach, "#c39c68")}</g></g>${text(t.person, 359, 190, { size: 14, anchor: "middle", width: 150, max: 1, fill: C.soft })}
<g class="say">${pill(t.message, 160, 200, C.ink, { color: C.paper, size: 14 })}</g></g>
${text(t.moreTitle, 72, 386, { size: 16, weight: 700, width: 900, max: 1, fill: C.soft })}
${t.more.map(([when, then], index) => { const tone = [[C.mist, C.blueDeep], [C.peach, "#94703f"], [C.rose, C.roseDeep]][index]; return `<g transform="translate(${72 + index * 324} 404)">${card(308, 100)}<circle class="${["f", "f2", "f3"][index]}" cx="30" cy="34" r="7" fill="${tone[1]}"/>${text(when, 50, 40, { size: 16.5, weight: 600, width: 240, max: 1 })}<path d="M30 48v16" stroke="${tone[1]}" stroke-width="2.5" stroke-dasharray="3 4"/><path d="M24 70h12" stroke="${tone[1]}" stroke-width="5" stroke-linecap="round"/>${text(then, 50, 76, { size: 15.5, width: 240, max: 1, fill: C.soft })}</g>`; }).join("")}`);
  },
  settingsRouting(t) {
    const seconds = 15;
    const tones = [[C.peach, "#94703f"], [C.sage, C.sageDeep], [C.blue, C.blueDeep]];
    const step = 100 / 3;
    const styles = t.files.map((_, index) => {
      const at = (part) => (index * step + part * step).toFixed(1);
      const row = 38 + index * 86;
      const start = index * 98 - 98;
      return `.m${index}{animation:m${index} ${seconds}s ease-in-out infinite;opacity:0}@keyframes m${index}{0%,${at(0.02)}%{transform:translate(0,${start}px);opacity:0}${at(0.08)}%{transform:translate(0,${start}px);opacity:1}${at(0.3)}%,${at(0.52)}%{transform:translate(226px,${row - 124}px);opacity:1}${at(0.8)}%{transform:translate(730px,${index * 112 - 112}px);opacity:1}${at(0.9)}%,100%{transform:translate(730px,${index * 112 - 100}px);opacity:0}}.h${index}{animation:h${index} ${seconds}s linear infinite;opacity:0}@keyframes h${index}{0%,${at(0.3)}%{opacity:0}${at(0.36)}%,${at(0.88)}%{opacity:1}${at(0.94)}%,100%{opacity:0}}`;
    }).join("");
    return svg(1100, 520, `${t.title}. ${t.rules.map((rule) => rule.join(" → ")).join(". ")}`, styles, `${sheet(30, 26, 1040, 460)}${title(t.title, 72, 84, 900)}
${t.files.map((name, index) => `<g transform="translate(72 ${128 + index * 98})"><g transform="scale(.82)" opacity=".5">${file(tones[index][1])}</g>${text(name, 0, 80, { size: 14, weight: 600, width: 190, max: 1 })}</g>`).join("")}
<g transform="translate(294 122)"><g filter="url(#lift)">${card(420, 292)}</g>${t.rules.map(([when, target], index) => `<g transform="translate(16 ${16 + index * 90})"><rect width="388" height="80" rx="14" fill="${C.paper}"/><rect class="h${index}" width="388" height="80" rx="14" fill="${index === 2 ? C.mist : tones[index][0]}" opacity="0"/><circle cx="86" cy="26" r="13" fill="${C.ink}"/>${text(String(index + 1), 86, 31, { size: 14, weight: 700, anchor: "middle", fill: C.paper })}${text(when, 110, 32, { size: 16.5, weight: 600, width: 264, max: 1 })}<path d="M88 58h20m-6-6 7 6-7 6" fill="none" stroke="${tones[index][1]}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>${text(target, 122, 64, { size: 16, weight: 700, width: 240, max: 1, fill: index === 2 ? C.blueDeep : tones[index][1] })}</g>`).join("")}</g>
${[0, 1, 2].map((index) => `<path d="M726 ${178 + index * 90}C770 ${178 + index * 90} 770 ${168 + index * 112} 812 ${168 + index * 112}" fill="none" stroke="${tones[index][1]}" stroke-width="3" stroke-linecap="round" stroke-dasharray="2 9" opacity=".6"/>`).join("")}
${t.stores.map((name, index) => `<g transform="translate(822 ${120 + index * 112})"><g filter="url(#lift)">${drum(tones[index][0], tones[index][1], 84, 84)}</g>${text(name, 100, 42, { size: 18, weight: 600, width: 116, max: 1 })}${text(t.notes[index], 100, 64, { size: 14, width: 116, max: 1, fill: C.soft })}</g>`).join("")}
${t.files.map((_, index) => `<g transform="translate(72 226)"><g class="m${index}"><g filter="url(#lift)" transform="scale(.78)">${file(tones[index][1])}</g></g></g>`).join("")}`);
  },
  settingsOidc(t) {
    const seconds = 10;
    return svg(1100, 520, `${t.title}. ${t.steps.join(". ")}. ${t.rule}`, `${phase("s1", seconds, 0, 34)}${phase("s2", seconds, 32, 66)}${phase("s3", seconds, 64, 99, 1)}.go{animation:go ${seconds}s ease-in-out infinite;opacity:0}@keyframes go{0%,17%{transform:none;opacity:0}19%{opacity:1}31%{transform:translateX(118px);opacity:1}33%,100%{transform:translateX(118px);opacity:0}}.back{animation:back ${seconds}s ease-in-out infinite;opacity:0}@keyframes back{0%,50%{transform:none;opacity:0}52%{opacity:1}64%{transform:translateX(118px);opacity:1}66%,100%{transform:translateX(118px);opacity:0}}.mouse{animation:mo ${seconds}s ease-in-out infinite;transform:translate(90px,70px)}@keyframes mo{0%{transform:translate(90px,70px)}11%,13%{transform:none}12%{transform:scale(.85)}26%,100%{transform:translate(90px,70px)}}.ok{animation:ok ${seconds}s linear infinite}@keyframes ok{0%,44%{opacity:0}48%,100%{opacity:1}}.in{animation:in ${seconds}s ease-out infinite}@keyframes in{0%,64%{opacity:0;transform:translateY(12px)}70%,97%{opacity:1;transform:none}100%{opacity:0}}`, `${sheet(30, 26, 1040, 460)}${title(t.title, 72, 84, 900)}
${[0, 1].map((index) => `<path d="M${344 + index * 340} 236H${412 + index * 340}" stroke="${C.soft}" stroke-width="3" stroke-linecap="round" stroke-dasharray="2 9" opacity=".6"/>`).join("")}
<g transform="translate(72 122)"><g filter="url(#lift)">${screen(262, 232)}</g><rect class="s1" x="-5" y="-5" width="272" height="242" rx="16" fill="none" stroke="${C.blue}" stroke-width="3"/>${text(t.login, 131, 68, { size: 22, serif: true, anchor: "middle", width: 220, max: 1 })}<rect x="26" y="88" width="210" height="30" rx="8" fill="${C.paper}" stroke="${C.line}" stroke-width="1.5"/><rect x="26" y="126" width="210" height="30" rx="8" fill="${C.paper}" stroke="${C.line}" stroke-width="1.5"/><rect x="26" y="174" width="210" height="40" rx="12" fill="${C.ink}"/>${[0, 1, 2, 3].map((index) => `<rect x="${38 + (index % 2) * 9}" y="${186 + Math.floor(index / 2) * 9}" width="7" height="7" rx="1.500" fill="${[C.rose, C.sage, C.blue, C.peach][index]}"/>`).join("")}${text(t.button, 64, 199, { size: 14.5, weight: 600, width: 162, max: 1, fill: C.paper })}<g transform="translate(168 200)"><g class="mouse"><path d="M0 0v30l8-7 6 13 6-3-6-12h11Z" fill="${C.ink}" stroke="${C.card}" stroke-width="2" stroke-linejoin="round"/></g></g></g>
<g transform="translate(420 122)"><g filter="url(#lift)">${card(254, 232)}</g><rect class="s2" x="-5" y="-5" width="264" height="242" rx="24" fill="none" stroke="${C.blue}" stroke-width="3"/><g transform="translate(74 26)"><path d="M0 92V26L53 0l53 26v66Z" fill="${C.blue}"/><path d="M-6 28 53-2l59 30" fill="none" stroke="${C.blueDeep}" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>${[0, 1, 2, 3].map((index) => `<rect x="${17 + index * 20}" y="40" width="12" height="14" rx="3" fill="${C.card}"/>`).join("")}<rect x="43" y="64" width="20" height="28" rx="4" fill="${C.card}"/></g><g class="ok">${tick(182, 112, 17)}</g>${text(t.provider, 127, 158, { size: 19, weight: 600, anchor: "middle", width: 226, max: 1 })}${text(t.asks, 127, 182, { size: 15, anchor: "middle", width: 226, max: 1, fill: C.blueDeep })}${text(t.providerNote, 127, 208, { size: 13, anchor: "middle", width: 230, max: 1, fill: C.soft })}</g>
<g transform="translate(760 122)"><g filter="url(#lift)">${card(268, 232)}</g><rect class="s3" x="-5" y="-5" width="278" height="242" rx="24" fill="none" stroke="${C.sageDeep}" stroke-width="3"/>${text(t.gets, 24, 36, { size: 14, weight: 700, width: 220, max: 1, fill: C.soft })}<g class="in"><g transform="translate(24 54)">${person(C.sage, C.sageDeep)}</g>${text(t.email, 90, 82, { size: 15, weight: 600, width: 160, max: 1 })}${text(t.group, 90, 105, { size: 14.5, width: 160, max: 1, fill: C.soft })}<path d="M24 138H244" stroke="${C.line}" stroke-width="1.5"/>${tick(38, 164)}${text(t.account, 62, 170, { size: 17, weight: 600, width: 190, max: 1 })}${pill(t.profile, 24, 202, C.sage, { anchor: "start", size: 15 })}</g></g>
<g transform="translate(320 214)"><g class="go"><g transform="scale(.75)">${lock(C.peach, C.ink)}</g></g></g><g transform="translate(662 210)"><g class="back" filter="url(#lift)"><rect width="66" height="46" rx="8" fill="${C.card}" stroke="${C.sageDeep}" stroke-width="2.5"/><circle cx="19" cy="19" r="7" fill="${C.sageDeep}"/><path d="M9 37c0-8 20-8 20 0M38 16h18M38 27h14" stroke="${C.sageDeep}" stroke-width="3.5" stroke-linecap="round" fill="none"/></g></g>
${t.steps.map((step, index) => `<g transform="translate(${[203, 547, 894][index]} 392)"><circle cx="0" cy="0" r="14" fill="${C.ink}"/>${text(String(index + 1), 0, 5, { size: 14, weight: 700, anchor: "middle", fill: C.paper })}${text(step, 0, 36, { size: 16.5, weight: 600, anchor: "middle", width: 290, max: 1 })}</g>`).join("")}
${text(t.rule, 550, 464, { size: 15, anchor: "middle", width: 940, max: 1, fill: C.blueDeep, weight: 600 })}`);
  },
  settingsEmail(t) {
    const seconds = 10;
    const mail = (subject, width) => `${text(subject, 24, 76, { size: 16, weight: 600, width: width - 48, max: 1 })}<path d="M24 92H${width - 24}" stroke="${C.line}" stroke-width="1.5"/><path d="M24 114H${width - 40}M24 132H${width - 80}" stroke="${C.line}" stroke-width="8" stroke-linecap="round"/>`;
    return svg(1100, 500, `${t.title}. ${t.steps.join(". ")}. ${t.rule}`, `.fly{animation:fly ${seconds}s ease-in-out infinite;opacity:0}@keyframes fly{0%,26%{transform:none;opacity:0}29%{opacity:1}44%,54%{transform:translate(182px,0);opacity:1}72%{transform:translate(372px,0);opacity:1}75%,100%{transform:translate(372px,0);opacity:0}}${phase("raw", seconds, 0, 22)}${phase("full", seconds, 20, 99, 1)}.got{animation:got ${seconds}s ease-out infinite}@keyframes got{0%,72%{opacity:0;transform:translateY(-14px)}78%,97%{opacity:1;transform:none}100%{opacity:0}}.w{animation:w 2.4s ease-in-out infinite}@keyframes w{50%{opacity:.3}}`, `${sheet(30, 26, 1040, 440)}${title(t.title, 72, 84, 900)}
<path d="M372 232H452M650 232H728" stroke="${C.soft}" stroke-width="3" stroke-linecap="round" stroke-dasharray="2 9" opacity=".6"/>
<g transform="translate(72 122)"><g filter="url(#lift)">${card(290, 222)}</g>${text(t.template, 24, 38, { size: 14, weight: 700, width: 220, max: 1, fill: C.roseDeep })}<g class="raw">${mail(t.subject, 290)}</g><g class="full">${mail(t.filled, 290)}</g>${pill(t.button, 24, 178, C.ink, { anchor: "start", color: C.paper, size: 14.5 })}</g>
<g transform="translate(464 146)"><g filter="url(#lift)">${[0, 1, 2].map((index) => `<g transform="translate(0 ${index * 50})"><rect width="174" height="42" rx="11" fill="${[C.blue, C.sage, C.rose][index]}"/><path d="M20 21h58" stroke="${C.card}" stroke-width="6" stroke-linecap="round"/><circle class="w" style="animation-delay:-${index * 0.7}s" cx="150" cy="21" r="6" fill="${C.card}"/></g>`).join("")}</g>${text(t.provider, 87, 176, { size: 17, weight: 600, anchor: "middle", width: 200, max: 1 })}<g transform="translate(${Math.round(87 - (widthOf(t.ok, 14.5) + 24) / 2)} 0)">${tick(9, 195, 9)}${text(t.ok, 24, 200, { size: 14.5, width: 180, max: 1, fill: C.sageDeep, weight: 600 })}</g></g>
<g transform="translate(738 122)"><g filter="url(#lift)">${screen(290, 222)}</g>${text(t.inbox, 24, 58, { size: 18, serif: true, width: 240, max: 1 })}<g class="got"><rect x="14" y="74" width="262" height="58" rx="13" fill="${C.blueSoft}"/><circle cx="34" cy="103" r="6" fill="${C.blueDeep}"/>${text(t.filled, 52, 109, { size: 15.5, weight: 600, width: 214, max: 1 })}</g>${[0, 1].map((index) => `<path d="M34 ${158 + index * 30}H${230 - index * 40}" stroke="${C.line}" stroke-width="9" stroke-linecap="round"/>`).join("")}</g>
<g transform="translate(326 206)"><g class="fly" filter="url(#lift)">${envelope(C.peach, C.roseDeep)}</g></g>
${[[551, 0], [217, 1], [883, 2]].map(([x, index]) => text(t.steps[index], x, 386, { size: 16, weight: 600, anchor: "middle", width: 320, max: 1 })).join("")}
${text(t.rule, 550, 432, { size: 15, anchor: "middle", width: 940, max: 1, fill: C.blueDeep, weight: 600 })}`);
  },
};
const KEYS = { banner: (t) => t, encryption: (t) => t.crypto };

for (const name of readdirSync(join(here, "texts"))) {
  const code = name.replace(".json", "");
  const texts = JSON.parse(readFileSync(join(here, "texts", name), "utf8"));
  mkdirSync(join(out, code), { recursive: true });
  // The guides exist in two languages: a picture made for them has no text elsewhere.
  for (const [id, draw] of Object.entries(pictures)) if (id in KEYS || texts[id]) writeFileSync(join(out, code, `${id.replace(/[A-Z]/gu, (letter) => `-${letter.toLowerCase()}`)}.svg`), draw((KEYS[id] ?? ((t) => t[id]))(texts)));
}
console.log(`${readdirSync(join(here, "texts")).length} language(s), ${Object.keys(pictures).length} pictures at most each`);
