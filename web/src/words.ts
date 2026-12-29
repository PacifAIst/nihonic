// Nihonic. Copyright (C) 2026 Manuel Herrador Muñoz. SPDX-License-Identifier: AGPL-3.0-only

/** What the website itself says. Languages without their own words here get English; the translations are in any language. */

const en = {
  placeholder: 'Write here', boxLabel: 'Your message, in Japanese or in your own language',
  strip: 'Free demo: expect mistakes. Chats not saved.',
  demo: 'Whichever free AI model is available answers, some better than others. Export what you want to keep.',
  soon: 'Coming: an Android app and a PC package, for your own key or a local model',
  startTitle: 'Start with one of these, or say anything', tap: 'Tap to send',
  menu: 'Menu', close: 'Close', language: 'Your language', level: 'Level', tone: 'Tone',
  levels: ['Beginner', 'Moderate', 'Advanced'], levelNotes: ['JLPT N5 to N4', 'JLPT N3 to N2', 'JLPT N1 and above'],
  tones: ['Formal', 'Informal', 'Keigo'], toneNotes: ['です and ます, as with a teacher', 'Plain forms, as with a friend', 'You are the guest of a hotel'],
  newChat: 'New chat', chats: 'Chats in this tab', rename: 'Rename', pin: 'Pin', unpin: 'Unpin', exportOne: 'Export', remove: 'Delete', sure: 'Delete it?', more: 'More',
  settings: 'Settings', donate: 'Donate', privacy: 'Privacy', code: 'Code',
  modes: { free: 'Hands-free', hold: 'Hold', tap: 'Tap', text: 'Text' },
  how: { free: 'Press the sun once, then just talk.', hold: 'Hold the sun while you talk.', tap: 'Press the sun, talk, press again.', text: '' },
  through: 'Your browser\'s maker writes it down.', here: 'Written down on this device.',
  noEars: 'This browser can\'t write down speech. Chrome, Edge and Safari can.',
  listening: 'Listening', heardNothing: 'I heard nothing. Try again.', stopped: 'Stopped, because nobody talked.',
  noMic: 'The microphone is blocked. Allow it in the address bar.', noService: 'The browser\'s speech service does not answer. Write instead, or try later.',
  send: 'Send', stop: 'Stop', record: 'Talk', clear: 'Clear', newer: 'New answer below',
  translate: 'Translation', speak: 'Read aloud', copy: 'Copy', copied: 'Copied', copiedHtml: 'Copied as HTML', copyHint: 'Copy. Hold for HTML.', noCopy: 'The browser did not allow copying.',
  thinking: 'Nihonic is writing', slowModels: 'Free models can take up to a minute.', again: 'Try again',
  trouble: {
    you: 'That was a lot of practice for today! The free answers are shared by everybody, so there is a daily limit for each person. See you tomorrow.',
    day: 'Today\'s free answers are used up for everybody. They come back at midnight UTC.',
    slow: 'Too fast for the free models. Wait a minute.',
    busy: 'The free AI models are busy.',
    broken: 'Something is wrong on this website\'s side.',
    bad: 'The website did not accept that. Reload the page.',
    offline: 'You are offline.',
  },
  toneChanged: 'New chat, so that the old tone doesn\'t mix in',
  theme: 'Colours', themes: { auto: 'As device', light: 'Light', dark: 'Dark' },
  soft: 'Softer contrast', readings: 'Show readings above kanji',
  aloud: 'Read answers aloud', alouds: { talk: 'When I talk', always: 'Always', never: 'Never' },
  voice: 'Voice', noVoice: 'This device has no Japanese voice. You can add one in its language settings.', online: 'online', speed: 'Speed',
  local: 'Write down speech on this device', localNote: 'Downloads Japanese for this browser once. Then no sound leaves the device.', localGo: 'Download', localWait: 'Downloading', localNo: 'It did not work.',
  keep: 'Keep chats until I close this tab', keepNote: 'Otherwise they are gone when you reload. They never stay on this device.',
  exportAll: 'Export all chats', nothing: 'There is nothing to export yet.',
};
export type Words = typeof en;

const es: Words = {
  placeholder: 'Escribe aquí', boxLabel: 'Tu mensaje, en japonés o en tu idioma',
  strip: 'Demo gratuita, con errores. No guarda chats.',
  demo: 'Contesta el modelo de IA gratuito que esté libre, unos mejores que otros. Exporta lo que quieras conservar.',
  soon: 'En camino: una app para Android y un paquete para PC, con tu propia clave o un modelo local',
  startTitle: 'Empieza con una de estas, o di cualquier otra cosa', tap: 'Toca para enviar',
  menu: 'Menú', close: 'Cerrar', language: 'Tu idioma', level: 'Nivel', tone: 'Tono',
  levels: ['Principiante', 'Intermedio', 'Avanzado'], levelNotes: ['JLPT N5 a N4', 'JLPT N3 a N2', 'JLPT N1 o más'],
  tones: ['Formal', 'Informal', 'Keigo'], toneNotes: ['です y ます, como con un profesor', 'Formas simples, como con un amigo', 'Eres el cliente de un hotel'],
  newChat: 'Conversación nueva', chats: 'Conversaciones de esta pestaña', rename: 'Renombrar', pin: 'Fijar', unpin: 'Soltar', exportOne: 'Exportar', remove: 'Borrar', sure: '¿Borrarla?', more: 'Más',
  settings: 'Ajustes', donate: 'Donar', privacy: 'Privacidad', code: 'Código',
  modes: { free: 'Manos libres', hold: 'Mantener', tap: 'Tocar', text: 'Texto' },
  how: { free: 'Pulsa el sol una vez y habla sin más.', hold: 'Mantén pulsado el sol mientras hablas.', tap: 'Pulsa el sol, habla y vuelve a pulsar.', text: '' },
  through: 'Lo transcribe el fabricante de tu navegador.', here: 'Se transcribe en este dispositivo.',
  noEars: 'Este navegador no sabe transcribir la voz. Chrome, Edge y Safari sí.',
  listening: 'Te escucho', heardNothing: 'No he oído nada. Prueba otra vez.', stopped: 'Parado, porque nadie hablaba.',
  noMic: 'El micrófono está bloqueado. Permítelo en la barra de direcciones.', noService: 'El servicio de voz del navegador no responde. Escribe, o prueba más tarde.',
  send: 'Enviar', stop: 'Parar', record: 'Hablar', clear: 'Vaciar', newer: 'Respuesta nueva abajo',
  translate: 'Traducción', speak: 'Leer en voz alta', copy: 'Copiar', copied: 'Copiado', copiedHtml: 'Copiado como HTML', copyHint: 'Copiar. Mantén pulsado para HTML.', noCopy: 'El navegador no ha permitido copiar.',
  thinking: 'Nihonic está escribiendo', slowModels: 'Los modelos gratuitos pueden tardar hasta un minuto.', again: 'Probar otra vez',
  trouble: {
    you: '¡Has practicado mucho por hoy! Las respuestas gratuitas son de todos, así que hay un límite diario por persona. Hasta mañana.',
    day: 'Las respuestas gratuitas de hoy se han agotado para todos. Vuelven a medianoche UTC.',
    slow: 'Demasiado rápido para los modelos gratuitos. Espera un minuto.',
    busy: 'Los modelos de IA gratuitos están ocupados.',
    broken: 'Algo falla en esta web.',
    bad: 'La web no ha aceptado eso. Recarga la página.',
    offline: 'No tienes conexión.',
  },
  toneChanged: 'Conversación nueva, para no mezclarla con el tono anterior',
  theme: 'Colores', themes: { auto: 'Automático', light: 'Claro', dark: 'Oscuro' },
  soft: 'Contraste más suave', readings: 'Mostrar la lectura sobre los kanji',
  aloud: 'Leer las respuestas en voz alta', alouds: { talk: 'Cuando hablo', always: 'Siempre', never: 'Nunca' },
  voice: 'Voz', noVoice: 'Este dispositivo no tiene voz japonesa. Puedes añadirla en sus ajustes de idioma.', online: 'en línea', speed: 'Velocidad',
  local: 'Transcribir la voz en este dispositivo', localNote: 'Descarga el japonés para este navegador una vez. Después, ningún sonido sale del dispositivo.', localGo: 'Descargar', localWait: 'Descargando', localNo: 'No ha funcionado.',
  keep: 'Conservar las conversaciones hasta que cierre esta pestaña', keepNote: 'Si no, desaparecen al recargar. Nunca se quedan en este dispositivo.',
  exportAll: 'Exportar todas las conversaciones', nothing: 'Todavía no hay nada que exportar.',
};

export const words = (language: string): Words => language === 'es' ? es : en;

/** With their own names, because that is how people find them. */
export const LANGUAGES: [string, string][] = [['ar', 'العربية'], ['ca', 'Català'], ['de', 'Deutsch'], ['en', 'English'], ['es', 'Español'], ['fr', 'Français'],
  ['hi', 'हिन्दी'], ['id', 'Bahasa Indonesia'], ['it', 'Italiano'], ['ko', '한국어'], ['nl', 'Nederlands'], ['pl', 'Polski'], ['pt', 'Português'], ['ru', 'Русский'],
  ['th', 'ไทย'], ['tr', 'Türkçe'], ['uk', 'Українська'], ['vi', 'Tiếng Việt'], ['zh', '中文']];

/** First sentences, so that nobody has to stare at an empty page. */
export const STARTERS = {
  formal: ['{今日|きょう}は{天気|てんき}がいいですね。', '{週末|しゅうまつ}に{映画|えいが}を{見|み}ました。', '{日本|にほん}の{食|た}べ{物|もの}が{好|す}きです。'],
  informal: ['{今日|きょう}、{何|なに}してた？', 'おなかすいた。{何|なに}{食|た}べる？', '{週末|しゅうまつ}、{暇|ひま}？'],
  keigo: ['チェックインをお{願|ねが}いします。', '{朝食|ちょうしょく}は{何時|なんじ}からですか。', '{荷物|にもつ}を{預|あず}かっていただけますか。'],
};
