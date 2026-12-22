import { loadTexts } from "./i18n";

// Texts first: the modules of the application use them as soon as they are imported.
void loadTexts("app").then(() => import("./start"));
