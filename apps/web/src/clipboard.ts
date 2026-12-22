import { intlLocale, t } from "./i18n";
/** Pasted screenshots all arrive as "image.png": give each a readable, unique name. */
export function nameClipboardImages(list: FileList): File[] {
  const stamp = new Intl.DateTimeFormat(intlLocale(), { dateStyle: "short", timeStyle: "medium" }).format(new Date()).replace(/[/:]/g, "-");
  return Array.from(list).map((file, index) =>
    /^image\.(png|jpe?g|gif|webp)$/i.test(file.name)
      ? new File([file], `Capture ${stamp}${list.length > 1 ? ` (${index + 1})` : ""}.${file.name.split(".").pop()}`, { type: file.type, lastModified: file.lastModified })
      : file);
}

/** Images and PDF read from the clipboard on a click. Ctrl+V goes through the page's paste event instead. */
export async function readClipboard(): Promise<File[]> {
  if (!navigator.clipboard?.read)
    throw new Error(
      t("Utilisez Ctrl+V : la lecture directe du presse-papiers n’est pas disponible dans ce navigateur."),
    );
  const items = await navigator.clipboard.read();
  const files: File[] = [];
  for (const item of items)
    for (const type of item.types) {
      if (!type.startsWith("image/") && type !== "application/pdf")
        continue;
      const blob = await item.getType(type);
      const extension = type.split("/")[1]?.replace("jpeg", "jpg") ?? "bin";
      files.push(
        new File(
          [blob],
          `presse-papiers-${Date.now()}-${files.length + 1}.${extension}`,
          { type },
        ),
      );
    }
  if (!files.length)
    throw new Error(
      t("Le presse-papiers ne contient aucun fichier ou image compatible."),
    );
  return files;
}
