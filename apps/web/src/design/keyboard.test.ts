import { describe, expect, it } from "vitest";
import { keyDigit, keyLetter } from "./keyboard";

const azerty = new Map([["KeyQ", "a"], ["KeyA", "q"], ["KeyM", ","], ["Semicolon", "m"], ["KeyE", "e"]]);
describe("keyboard layouts", () => {
  it("reads the printed letter, also when Alt or AltGr changes the character", () => {
    expect(keyLetter({ key: "a", code: "KeyQ" }, azerty)).toBe("a");
    expect(keyLetter({ key: "æ", code: "KeyQ" }, azerty)).toBe("a");
    expect(keyLetter({ key: "€", code: "KeyE" }, azerty)).toBe("e");
    expect(keyLetter({ key: "µ", code: "Semicolon" }, azerty)).toBe("m");
    expect(keyLetter({ key: ",", code: "KeyM" }, azerty)).toBe("");
  });
  it("falls back to the position for other alphabets and browsers without the layout", () => {
    expect(keyLetter({ key: "з", code: "KeyP" }, new Map([["KeyP", "з"]]))).toBe("p");
    expect(keyLetter({ key: "π", code: "KeyP" }, null)).toBe("p");
  });
  it("reads digits without Shift on AZERTY and on the numeric pad", () => {
    expect(keyDigit({ key: "é", code: "Digit2" })).toBe("2");
    expect(keyDigit({ key: "2", code: "Numpad2" })).toBe("2");
    expect(keyDigit({ key: "à", code: "Digit0" })).toBe("");
  });
});
