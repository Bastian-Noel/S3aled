import type { Catalogue, LanguageCode } from "@s3aled/contracts";
import en from "./en.json" with { type: "json" };
import enGB from "./en-GB.json" with { type: "json" };
import frCA from "./fr-CA.json" with { type: "json" };
import es from "./es.json" with { type: "json" };
import es419 from "./es-419.json" with { type: "json" };
import pt from "./pt.json" with { type: "json" };
import ptPT from "./pt-PT.json" with { type: "json" };
import de from "./de.json" with { type: "json" };
import it from "./it.json" with { type: "json" };
import nl from "./nl.json" with { type: "json" };
import ru from "./ru.json" with { type: "json" };
import el from "./el.json" with { type: "json" };
import id from "./id.json" with { type: "json" };
import hi from "./hi.json" with { type: "json" };
import bn from "./bn.json" with { type: "json" };
import zhHans from "./zh-Hans.json" with { type: "json" };
import ja from "./ja.json" with { type: "json" };

/** French is the language of the source texts: it needs no file. */
export const catalogues: Partial<Record<LanguageCode, Catalogue>> = { en, "en-GB": enGB, "fr-CA": frCA, es, "es-419": es419, pt, "pt-PT": ptPT, de, it, nl, ru, el, id, hi, bn, "zh-Hans": zhHans, ja };
