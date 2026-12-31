// Nihonic. Copyright (C) 2026 Manuel Herrador Muñoz. SPDX-License-Identifier: AGPL-3.0-only

/** True or false in every page, set by web/build.mjs. Written out as globalThis.PC in a condition, the build leaves the other side out. */
declare var APP: boolean;
declare var PC: boolean;
declare var PLAY: boolean;
/** TinyASR for the website: its files, their size, and a name that changes with them. */
declare var TINY: { version: string; files: string[]; size: number };
