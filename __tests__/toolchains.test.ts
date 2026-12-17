import { describe, it, expect } from "@jest/globals";
import * as path from "path";
import { fileURLToPath } from "url";
import { resolveToolchain, compareVersions, type RunnerPlatform } from "../src/toolchains.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.join(__dirname, "..");

describe("resolveToolchain", () => {
  it("resolves arm-none-eabi (xpack) on linux-x64", () => {
    const entry = resolveToolchain(REPO_ROOT, "arm-none-eabi", "15.2.1-1.1", "linux-x64");
    expect(entry.url).toContain("arm-none-eabi");
    expect(entry.url).toContain("15.2.1-1.1");
    expect(entry.url).toContain("linux-x64");
    expect(entry.sha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it("resolves arm-none-eabi (xpack) on linux-arm64", () => {
    const entry = resolveToolchain(REPO_ROOT, "arm-none-eabi", "15.2.1-1.1", "linux-arm64");
    expect(entry.url).toContain("linux-arm64");
    expect(entry.sha256).toHaveLength(64);
  });

  it("resolves arm-none-eabi (xpack) on windows-x64", () => {
    const entry = resolveToolchain(REPO_ROOT, "arm-none-eabi", "15.2.1-1.1", "windows-x64");
    expect(entry.url).toContain("win32-x64");
    expect(entry.sha256).toHaveLength(64);
  });

  it("resolves aarch64-none-elf (xpack) on linux-x64", () => {
    const entry = resolveToolchain(REPO_ROOT, "aarch64-none-elf", "14.2.1-1.1", "linux-x64");
    expect(entry.url).toContain("aarch64-none-elf");
    expect(entry.sha256).toHaveLength(64);
  });

  it("resolves arm-none-eabi (arm official) on linux-x64", () => {
    const entry = resolveToolchain(REPO_ROOT, "arm-none-eabi", "14.2.rel1", "linux-x64");
    expect(entry.url).toContain("arm-gnu-toolchain");
    expect(entry.url).toContain("x86_64-arm-none-eabi");
    expect(entry.sha256).toHaveLength(64);
  });

  it("resolves arm-none-eabi (arm official) on linux-arm64", () => {
    const entry = resolveToolchain(REPO_ROOT, "arm-none-eabi", "14.2.rel1", "linux-arm64");
    expect(entry.url).toContain("aarch64-arm-none-eabi");
    expect(entry.sha256).toHaveLength(64);
  });

  it("resolves arm-none-eabi (arm official) on windows-x64", () => {
    const entry = resolveToolchain(REPO_ROOT, "arm-none-eabi", "14.2.rel1", "windows-x64");
    expect(entry.url).toContain("mingw-w64-x86_64-arm-none-eabi");
    expect(entry.sha256).toHaveLength(64);
  });

  it("resolves arm-none-linux-gnueabihf on linux-x64", () => {
    const entry = resolveToolchain(REPO_ROOT, "arm-none-linux-gnueabihf", "14.2.rel1", "linux-x64");
    expect(entry.url).toContain("arm-none-linux-gnueabihf");
    expect(entry.sha256).toHaveLength(64);
  });

  it("resolves arm-none-linux-gnueabihf on linux-arm64", () => {
    const entry = resolveToolchain(REPO_ROOT, "arm-none-linux-gnueabihf", "14.2.rel1", "linux-arm64");
    expect(entry.url).toContain("aarch64-arm-none-linux-gnueabihf");
    expect(entry.sha256).toHaveLength(64);
  });

  it("resolves arm-none-linux-gnueabihf on windows-x64", () => {
    const entry = resolveToolchain(REPO_ROOT, "arm-none-linux-gnueabihf", "14.2.rel1", "windows-x64");
    expect(entry.url).toContain("mingw-w64-x86_64-arm-none-linux-gnueabihf");
    expect(entry.sha256).toHaveLength(64);
  });

  it("resolves aarch64-none-linux-gnu on linux-x64", () => {
    const entry = resolveToolchain(REPO_ROOT, "aarch64-none-linux-gnu", "14.2.rel1", "linux-x64");
    expect(entry.url).toContain("x86_64-aarch64-none-linux-gnu");
    expect(entry.sha256).toHaveLength(64);
  });

  it("resolves aarch64-none-linux-gnu on linux-arm64", () => {
    const entry = resolveToolchain(REPO_ROOT, "aarch64-none-linux-gnu", "14.2.rel1", "linux-arm64");
    expect(entry.url).toContain("aarch64-aarch64-none-linux-gnu");
    expect(entry.sha256).toHaveLength(64);
  });

  it("resolves aarch64-none-linux-gnu on windows-x64", () => {
    const entry = resolveToolchain(REPO_ROOT, "aarch64-none-linux-gnu", "14.2.rel1", "windows-x64");
    expect(entry.url).toContain("mingw-w64-x86_64-aarch64-none-linux-gnu");
    expect(entry.sha256).toHaveLength(64);
  });

  it("resolves aarch64_be-none-linux-gnu on linux-x64", () => {
    const entry = resolveToolchain(REPO_ROOT, "aarch64_be-none-linux-gnu", "15.3.rel1", "linux-x64");
    expect(entry.url).toContain("x86_64-aarch64_be-none-linux-gnu");
    expect(entry.sha256).toHaveLength(64);
    expect(entry.prefix).toBeUndefined();
  });

  it("reports the version it resolved, for latest as well", () => {
    expect(resolveToolchain(REPO_ROOT, "aarch64_be-none-linux-gnu", "15.3.rel1", "linux-x64").version).toBe("15.3.rel1");
    expect(resolveToolchain(REPO_ROOT, "aarch64_be-none-linux-gnu", "latest", "linux-x64").version).toMatch(/^\d+\.\d+\.rel\d+$/); // ponytail: concrete, not pinned, so new Arm releases don't break it
  });

  it("aarch64_be-none-linux-gnu not available on linux-arm64 (Arm ships an x86_64 host only)", () => {
    expect(() =>
      resolveToolchain(REPO_ROOT, "aarch64_be-none-linux-gnu", "latest", "linux-arm64")
    ).toThrow(/not found/);
  });

  it("resolves riscv64-buildroot-linux-gnu (bootlin) on linux-x64", () => {
    const entry = resolveToolchain(REPO_ROOT, "riscv64-buildroot-linux-gnu", "latest", "linux-x64");
    expect(entry.url).toContain("riscv64-lp64d--glibc--stable");
    expect(entry.sha256).toHaveLength(64);
  });

  it("resolves riscv32-buildroot-linux-gnu (bootlin) on linux-x64", () => {
    const entry = resolveToolchain(REPO_ROOT, "riscv32-buildroot-linux-gnu", "latest", "linux-x64");
    expect(entry.url).toContain("riscv32-ilp32d--glibc--stable");
    expect(entry.sha256).toHaveLength(64);
  });

  it("resolves riscv32-esp-elf (espressif) on darwin-x64 and darwin-arm64", () => {
    expect(resolveToolchain(REPO_ROOT, "riscv32-esp-elf", "latest", "darwin-x64").url).toContain("x86_64-apple-darwin");
    expect(resolveToolchain(REPO_ROOT, "riscv32-esp-elf", "latest", "darwin-arm64").url).toContain("aarch64-apple-darwin");
  });

  it("resolves arm-none-eabi (xpack) on darwin-arm64", () => {
    const entry = resolveToolchain(REPO_ROOT, "arm-none-eabi", "15.2.1-1.1", "darwin-arm64");
    expect(entry.url).toContain("darwin-arm64");
    expect(entry.sha256).toHaveLength(64);
  });

  it("resolves arm-none-eabi (xpack) on darwin-x64", () => {
    const entry = resolveToolchain(REPO_ROOT, "arm-none-eabi", "15.2.1-1.1", "darwin-x64");
    expect(entry.url).toContain("darwin-x64");
    expect(entry.sha256).toHaveLength(64);
  });

  it("resolves arm-none-eabi (arm official) on darwin-arm64", () => {
    const entry = resolveToolchain(REPO_ROOT, "arm-none-eabi", "15.2.rel1", "darwin-arm64", "arm");
    expect(entry.url).toContain("darwin-arm64-arm-none-eabi");
    expect(entry.sha256).toHaveLength(64);
  });

  it("resolves xtensa-esp-elf (espressif) on darwin-x64", () => {
    const entry = resolveToolchain(REPO_ROOT, "xtensa-esp-elf", "latest", "darwin-x64");
    expect(entry.url).toContain("x86_64-apple-darwin");
    expect(entry.sha256).toHaveLength(64);
  });

  it("avr not available on darwin-arm64", () => {
    expect(() =>
      resolveToolchain(REPO_ROOT, "avr", "latest", "darwin-arm64")
    ).toThrow(/not found/);
  });

  it("resolves xpack x86_64-gcc on linux-x64", () => {
    const entry = resolveToolchain(REPO_ROOT, "x86_64-gcc", "15.2.0-1", "linux-x64");
    expect(entry.url).toContain("gcc-xpack");
    expect(entry.sha256).toHaveLength(64);
  });

  it("resolves xpack x86_64-gcc on windows-x64", () => {
    const entry = resolveToolchain(REPO_ROOT, "x86_64-gcc", "15.2.0-1", "windows-x64");
    expect(entry.url).toContain("win32-x64");
    expect(entry.sha256).toHaveLength(64);
  });

  it("resolves winlibs x86_64-w64-mingw32-ucrt on windows-x64", () => {
    const entry = resolveToolchain(REPO_ROOT, "x86_64-w64-mingw32-ucrt", "16.1.0", "windows-x64");
    expect(entry.url).toContain("winlibs");
    expect(entry.url).toContain("ucrt");
    expect(entry.sha256).toHaveLength(64);
  });

  it("resolves latest version when version=latest", () => {
    const entry = resolveToolchain(REPO_ROOT, "arm-none-eabi", "latest", "linux-x64");
    expect(entry.url).toBeTruthy();
  });

  it("resolves avr on linux-x64", () => {
    const entry = resolveToolchain(REPO_ROOT, "avr", "14.1.0", "linux-x64");
    expect(entry.url).toBeTruthy();
  });

  it("throws for unsupported platform", () => {
    expect(() =>
      resolveToolchain(REPO_ROOT, "arm-none-eabi", "latest", "windows-arm64" as RunnerPlatform)
    ).toThrow(/No toolchain database available/);
  });

  it("resolves arm-none-eabi with explicit xpack vendor", () => {
    const entry = resolveToolchain(REPO_ROOT, "arm-none-eabi", "15.2.1-1.1", "linux-x64", "xpack");
    expect(entry.url).toContain("15.2.1-1.1");
    expect(entry.sha256).toHaveLength(64);
  });

  it("resolves arm-none-eabi with explicit arm vendor", () => {
    const entry = resolveToolchain(REPO_ROOT, "arm-none-eabi", "14.2.rel1", "linux-x64", "arm");
    expect(entry.url).toContain("arm-gnu-toolchain");
    expect(entry.sha256).toHaveLength(64);
  });

  it("throws for unknown vendor", () => {
    expect(() =>
      resolveToolchain(REPO_ROOT, "arm-none-eabi", "latest", "linux-x64", "nonexistent-vendor")
    ).toThrow(/vendor/);
  });

  it("throws for unknown toolchain with helpful message", () => {
    expect(() =>
      resolveToolchain(REPO_ROOT, "nonexistent-gcc", "1.0.0", "linux-x64")
    ).toThrow(/Available:/);
  });

  it("reports Object.prototype names as not found instead of resolving them", () => {
    expect(() => resolveToolchain(REPO_ROOT, "arm-none-eabi", "constructor", "linux-x64"))
      .toThrow(/Version "constructor" not found/);
    expect(() => resolveToolchain(REPO_ROOT, "toString", "latest", "linux-x64")).toThrow(/not found/);
  });

  it("returns the vendor the entry was resolved from", () => {
    expect(resolveToolchain(REPO_ROOT, "arm-none-eabi", "14.2.rel1", "linux-x64").vendor).toBe("arm");
    expect(resolveToolchain(REPO_ROOT, "arm-none-eabi", "15.2.1-1.1", "linux-x64").vendor).toBe("xpack");
  });

  it("throws for unknown version with available versions list", () => {
    expect(() =>
      resolveToolchain(REPO_ROOT, "arm-none-eabi", "0.0.1", "linux-x64")
    ).toThrow(/Available versions:/);
  });

  it("resolves xtensa-esp-elf (espressif) on windows-x64", () => {
    const entry = resolveToolchain(REPO_ROOT, "xtensa-esp-elf", "latest", "windows-x64");
    expect(entry.url).toContain("x86_64-w64-mingw32");
    expect(entry.sha256).toHaveLength(64);
  });

  it("resolves riscv32-esp-elf (espressif) on windows-x64", () => {
    const entry = resolveToolchain(REPO_ROOT, "riscv32-esp-elf", "latest", "windows-x64");
    expect(entry.url).toContain("x86_64-w64-mingw32");
    expect(entry.sha256).toHaveLength(64);
  });

  it("returns the database prefix for winlibs, whose names don't match its binaries", () => {
    expect(resolveToolchain(REPO_ROOT, "x86_64-w64-mingw32-ucrt", "latest", "windows-x64").prefix)
      .toBe("x86_64-w64-mingw32-");
    expect(resolveToolchain(REPO_ROOT, "i686-w64-mingw32-msvcrt", "latest", "windows-x64").prefix)
      .toBe("i686-w64-mingw32-");
  });

  it("resolves xpack x86_64-w64-mingw32-gcc on windows-x64", () => {
    const entry = resolveToolchain(REPO_ROOT, "x86_64-w64-mingw32-gcc", "15.2.0-2", "windows-x64", "xpack");
    expect(entry.url).toContain("win32-x64");
    expect(entry.sha256).toHaveLength(64);
  });
});

describe("compareVersions", () => {
  it("treats a release suffix as newer than a pure numeric patch", () => {
    expect(compareVersions("14.2.rel1", "14.2.0")).toBeGreaterThan(0);
  });

  it("compares numeric segments by value, not lexicographically", () => {
    expect(compareVersions("9.2.0", "10.1.0")).toBeLessThan(0);
    expect(compareVersions("2.0", "10.0")).toBeLessThan(0);
  });

  it("compares underscore-separated date suffixes numerically", () => {
    expect(compareVersions("13.2.0_20240530", "13.2.0_20240305")).toBeGreaterThan(0);
  });

  it("compares mixed alphanumeric parts by digit and non-digit runs", () => {
    expect(compareVersions("15.3.rel10", "15.3.rel9")).toBeGreaterThan(0);
    expect(compareVersions("15.3.rel9", "15.3.rel10")).toBeLessThan(0);
    expect(compareVersions("stable-2026.08-1", "stable-2025.08-1")).toBeGreaterThan(0);
    expect(compareVersions("16.1.0posix-r10", "16.1.0posix-r2")).toBeGreaterThan(0);
  });

  it("is reflexive for equal versions", () => {
    expect(compareVersions("15.2.1-1.1", "15.2.1-1.1")).toBe(0);
  });
});
