// Nihonic. Copyright (C) 2026 Manuel Herrador Muñoz. SPDX-License-Identifier: AGPL-3.0-only

/** What the bot itself says. Languages without their own words here get English. */

export interface Words {
  hello: string; free: string; settings: string; level: string; tone: string; readings: string;
  levels: [string, string, string]; tones: [string, string, string];
  fresh: string; gone: string; saved: string; help: string; heard: string;
  quota: string; busy: string; broken: string; daily: string; onlyText: string; tooLong: string; noVoice: string; notHeard: string;
  language: string; donate: string; commands: [string, string][];
}

const en: Words = {
  hello: 'こんにちは！ I am Nihonic. Write to me in Japanese, or in your own language if you get stuck. I answer in Japanese, correct your mistakes, and hide the translation until you tap it.',
  free: 'This is a free demo. A different free AI model may answer each time, so expect mistakes. Your messages go to OpenRouter and the company that runs the model, so please don\'t write anything private. I keep the last 12 messages, and delete everything after 30 days without a message, or at once with /delete.',
  settings: 'Your settings',
  level: 'Level', tone: 'Tone', readings: 'Readings',
  levels: ['Beginner', 'Moderate', 'Advanced'], tones: ['Formal', 'Informal', 'Keigo'],
  fresh: 'New chat. What shall we talk about?', gone: 'Everything is deleted.', saved: 'Saved.',
  help: '/new starts a new chat\n/settings changes level, tone and readings\n/lang es changes the language of the translations (en, es, fr, de…)\n/delete deletes everything I know about this chat\n/donate keeps Nihonic free',
  heard: 'I heard',
  quota: 'Today\'s free answers are used up for everybody. They come back at midnight UTC.',
  busy: 'The free AI models are busy. Please send that again in a minute.',
  broken: 'Something is wrong on my side. Please try again later.',
  daily: 'That was a lot of practice for today! The free answers are shared by everybody, so there is a daily limit per person. See you tomorrow.',
  onlyText: 'I understand text and voice messages.', tooLong: 'That is too long for me. Up to one minute of voice or 500 characters, please.',
  noVoice: 'I can\'t listen right now. Please write instead.', notHeard: 'I could not hear any words. Please try again.',
  language: 'I don\'t know that language. Try /lang en or /lang es.',
  donate: '♥ Donate',
  commands: [['new', 'Start a new chat'], ['settings', 'Level, tone and readings'], ['help', 'All commands'], ['donate', 'Keep Nihonic free']],
};

const es: Words = {
  hello: 'こんにちは！ Soy Nihonic. Escríbeme en japonés, o en tu idioma si te atascas. Te contesto en japonés, corrijo tus errores y escondo la traducción hasta que la toques.',
  free: 'Esto es una demo gratuita. Cada vez puede contestar un modelo de IA gratuito distinto, así que habrá errores. Tus mensajes pasan por OpenRouter y por la empresa del modelo: no escribas nada privado. Guardo los últimos 12 mensajes y lo borro todo tras 30 días sin mensajes, o al momento con /delete.',
  settings: 'Tus ajustes',
  level: 'Nivel', tone: 'Tono', readings: 'Lecturas',
  levels: ['Principiante', 'Medio', 'Avanzado'], tones: ['Formal', 'Informal', 'Keigo'],
  fresh: 'Chat nuevo. ¿De qué hablamos?', gone: 'Todo borrado.', saved: 'Guardado.',
  help: '/new empieza un chat nuevo\n/settings cambia nivel, tono y lecturas\n/lang en cambia el idioma de las traducciones (es, en, fr, de…)\n/delete borra todo lo que sé de este chat\n/donate mantiene Nihonic gratis',
  heard: 'He oído',
  quota: 'Se han agotado las respuestas gratuitas de hoy para todo el mundo. Vuelven a medianoche UTC.',
  busy: 'Los modelos gratuitos están ocupados. Envíalo otra vez en un minuto.',
  broken: 'Algo falla por mi parte. Prueba más tarde.',
  daily: '¡Cuánta práctica por hoy! Las respuestas gratuitas se reparten entre todos, así que hay un límite diario por persona. Hasta mañana.',
  onlyText: 'Entiendo mensajes de texto y de voz.', tooLong: 'Es demasiado largo para mí. Hasta un minuto de voz o 500 caracteres.',
  noVoice: 'Ahora no puedo escuchar. Escríbemelo, por favor.', notHeard: 'No he oído ninguna palabra. Prueba otra vez.',
  language: 'No conozco ese idioma. Prueba /lang es o /lang en.',
  donate: '♥ Donar',
  commands: [['new', 'Empezar un chat nuevo'], ['settings', 'Nivel, tono y lecturas'], ['help', 'Todos los comandos'], ['donate', 'Mantener Nihonic gratis']],
};

export const WORDS: Record<string, Words> = { en, es };
export const words = (language: string): Words => WORDS[language] ?? en;
