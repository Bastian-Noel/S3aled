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
