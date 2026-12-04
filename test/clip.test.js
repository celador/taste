import { describe, it, expect } from "vitest";
import { parseClip, formatTime } from "../src/lib/clip.js";

describe("parseClip", () => {
  it("reads the video id and a seconds start", () => {
    const c = parseClip("https://www.youtube.com/watch?v=FOow1L7jkmA&t=5893s");
    expect(c.id).toBe("FOow1L7jkmA");
    expect(c.start).toBe(5893);
    expect(c.embedUrl).toBe("https://www.youtube-nocookie.com/embed/FOow1L7jkmA?start=5893&rel=0");
  });

  it("reads h/m/s and bare-number starts", () => {
    expect(parseClip("https://www.youtube.com/watch?v=abc123def45&t=1h2m3s").start).toBe(3723);
    expect(parseClip("https://www.youtube.com/watch?v=abc123def45&t=95").start).toBe(95);
    expect(parseClip("https://youtu.be/abc123def45?t=42").start).toBe(42);
  });

  it("starts at 0 when there is no time", () => {
    expect(parseClip("https://www.youtube.com/watch?v=abc123def45").start).toBe(0);
  });

  it("returns null for a link it cannot embed", () => {
    expect(parseClip("https://example.com/podcast/1")).toBeNull();
  });
});

describe("formatTime", () => {
  it("formats like a video player", () => {
    expect(formatTime(5893)).toBe("1:38:13");
    expect(formatTime(95)).toBe("1:35");
    expect(formatTime(7)).toBe("0:07");
  });
});
