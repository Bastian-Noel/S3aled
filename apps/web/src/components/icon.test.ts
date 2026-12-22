import { expect, it } from "vitest";
import { fileIconName } from "./icon";

it("chooses the drawing of a file from its name", () => {
  expect(["a.PNG", "archive.tar.gz", "contacts.csv", "config.json", "notes.txt", "README", ".zip.unknown"].map(fileIconName))
    .toEqual(["file-image", "file-zip", "file-table", "file-code", "file-text", "file", "file"]);
});
