import assert from "node:assert/strict";
import test from "node:test";
import {
  newGalleryItem,
  type GalleryItemStatus,
} from "@/features/screenshots/components/gallery-upload-model.ts";
import {
  batchProgress,
  itemProgress,
  startEstimate,
  type BatchProgress,
} from "@/features/screenshots/upload/upload-progress.ts";
import {
  accountChangeText,
  accountFinishingText,
  batchBytesText,
  batchTimeText,
  cancelItemText,
  cancelledText,
  galleryQueuedDiscardText,
  itemStageText,
  nearEndText,
  percentText,
  processingText,
  publishedCountText,
  quietText,
  rateText,
  sentText,
  timeLeftText,
  transferText,
  trayDoneAnnouncement,
  trayHeadline,
  trayKeepsGoingText,
  trayLabel,
  uploadAgainText,
} from "@/features/screenshots/upload/upload-text.ts";

/**
 * The upload queue's words: sizes, rates and the time left in each
 * reader's own numbers, the stages, and the tray's lines, in three
 * languages, without an em dash.
 */

const LANGS = ["pt-BR", "en", "es"] as const;
const EM_DASH = String.fromCharCode(0x2014);
const MB = 1024 * 1024;
const NBSP = String.fromCharCode(0xa0);
const plain = (text: string) => text.replaceAll(NBSP, " ").replaceAll(" ", " ");

const shot = (status: GalleryItemStatus) => ({
  ...newGalleryItem(
    new File([new Uint8Array(8)], "boss.png", { type: "image/png" }),
    "shot",
    "blob:boss",
  ),
  status,
});

function base(over: Partial<BatchProgress> = {}): BatchProgress {
  return {
    total: 3,
    published: 1,
    failed: 0,
    cancelled: 0,
    inFlight: 2,
    position: 2,
    fraction: 0.5,
    serving: 0,
    sent: 2 * MB,
    size: 6 * MB,
    sizeKnown: true,
    secondsLeft: null,
    near: false,
    processing: false,
    quiet: false,
    ...over,
  };
}

test("bytes read as the reader writes numbers, in one unit, the sent part never ahead", () => {
  assert.equal(transferText("pt-BR", 2.15 * MB, 6.84 * MB), "2,1 de 6,8 MB");
  assert.equal(transferText("en", 2.15 * MB, 6.84 * MB), "2.1 of 6.8 MB");
  assert.equal(transferText("es", 2.15 * MB, 6.84 * MB), "2,1 de 6,8 MB");
  // One decimal always, so the line keeps its width as it climbs.
  assert.equal(transferText("pt-BR", 2 * MB, 7 * MB), "2,0 de 7,0 MB");
  // Rounded down: not "6,8 de 6,8" before the last bytes go.
  assert.equal(transferText("en", 6.79 * MB, 6.8 * MB), "6.7 of 6.8 MB");
  assert.equal(transferText("en", 120 * 1024, 340 * 1024), "120 of 340 KB");
  assert.equal(transferText("pt-BR", 0, 300), "0 de 1 KB");
  assert.equal(rateText("pt-BR", 1.25 * MB), "1,3 MB/s");
  assert.equal(rateText("en", 340 * 1024), "340 KB/s");
  assert.equal(plain(percentText("pt-BR", 0.31)), "31%");
  assert.equal(plain(percentText("es", 0.31)), "31 %");
  // Rounded down, as the bytes are: never 100% before every byte has gone.
  assert.equal(plain(percentText("en", 0.996)), "99%");
  assert.equal(plain(percentText("pt-BR", 0.29)), "29%");
  assert.equal(plain(percentText("pt-BR", 1)), "100%");
  assert.equal(sentText("en", 4.2 * MB), "4.2 MB sent");
  assert.equal(sentText("pt-BR", 4.2 * MB), "4,2 MB enviados");
});

test("every amount sent is said one way: the batch never claims more than its items", () => {
  // The screenshots: the batch's total rounded to the nearest over an
  // item's rounded down ("1,3 MB enviados" over "1,2 de 1,8 MB"), and in
  // kilobytes over megabytes ("343 KB enviados" over "0,3 de 1,8 MB").
  const picture = 1.8 * MB;
  assert.equal(transferText("pt-BR", 1.27 * MB, picture), "1,2 de 1,8 MB");
  assert.equal(sentText("pt-BR", 1.27 * MB, picture), "1,2 MB enviados");
  assert.equal(transferText("pt-BR", 343 * 1024, picture), "0,3 de 1,8 MB");
  assert.equal(sentText("pt-BR", 343 * 1024, picture), "0,3 MB enviados");
  assert.equal(
    batchBytesText(
      "pt-BR",
      base({ sent: 343 * 1024, size: picture, sizeKnown: false }),
    ),
    "0,3 MB enviados",
  );
  // Under a megabyte of everything, kilobytes, rounded down; nothing sent
  // is nothing, not "1 KB".
  assert.equal(sentText("en", 120.9 * 1024, 340 * 1024), "120 KB sent");
  assert.equal(sentText("es", 0, 340 * 1024), "0 KB enviados");
  assert.equal(sentText("pt-BR", 0, picture), "0,0 MB enviados");
  // Whatever the bytes, the batch's number is the item's when it is the
  // only one sending: one rounding, one unit.
  for (const total of [300, 340 * 1024, 0.99 * MB, MB, 1.8 * MB, 6.84 * MB])
    for (const share of [0, 0.03, 0.19, 0.5, 0.704, 0.95, 0.999, 1]) {
      const loaded = Math.round(total * share);
      for (const lang of LANGS) {
        const item = plain(transferText(lang, loaded, total)).split(" ")[0];
        const batch = plain(sentText(lang, loaded, total)).split(" ")[0];
        assert.equal(batch, item, `${lang} ${loaded} of ${total}`);
      }
    }
});

test("the time left is coarse, and agrees in number", () => {
  const cases: [number, string, string, string][] = [
    [3, "faltam alguns segundos", "a few seconds left", "quedan unos segundos"],
    [12, "faltam 15 s", "15 s left", "quedan 15 s"],
    [40, "faltam 40 s", "40 s left", "quedan 40 s"],
    [58, "falta 1 min", "1 min left", "queda 1 min"],
    [150, "faltam 3 min", "3 min left", "quedan 3 min"],
    [3600, "falta 1 h", "1 h left", "queda 1 h"],
    [3600 + 20 * 60, "falta 1 h 20 min", "1 h 20 min left", "queda 1 h 20 min"],
    [2 * 3600 + 300, "faltam 2 h 5 min", "2 h 5 min left", "quedan 2 h 5 min"],
  ];
  for (const [seconds, pt, en, es] of cases) {
    assert.equal(timeLeftText("pt-BR", seconds), pt, String(seconds));
    assert.equal(timeLeftText("en", seconds), en, String(seconds));
    assert.equal(timeLeftText("es", seconds), es, String(seconds));
  }
});

test("each stage has its words, and sending shows its numbers", () => {
  const estimate = {
    ...startEstimate(0, 0),
    shown: 40,
    rate: MB,
    samples: 9,
    at: 5_000,
  };
  const progress = itemProgress(shot({ phase: "sending", progress: 30 }), {
    loaded: 2.1 * MB,
    total: 6.8 * MB,
    processing: false,
    estimate,
  });
  const words = itemStageText("pt-BR", "shot", progress);
  assert.equal(words.stage, "Enviando");
  assert.equal(plain(words.line), "Enviando · 2,1 de 6,8 MB · 30%");
  // The rate in the encoder's size words ("6,1 MB"), which drop a ",0".
  assert.equal(words.detail, "1 MB/s · faltam 40 s");

  // Nothing counted for a while: the stall's words instead of a time.
  const stalled = itemProgress(
    shot({ phase: "sending", progress: 30 }),
    { loaded: 2.1 * MB, total: 6.8 * MB, processing: false, estimate },
    0,
    estimate.at + 3_000,
  );
  assert.equal(stalled.quiet, true);
  assert.equal(stalled.secondsLeft, null);
  const quiet = itemStageText("pt-BR", "shot", stalled);
  assert.equal(plain(quiet.line), "Enviando · 2,1 de 6,8 MB · 30%");
  assert.equal(quiet.detail, "Aguardando a conexão");
  assert.equal(itemStageText("en", "shot", stalled).detail, quietText("en"));

  const near = itemProgress(shot({ phase: "sending", progress: 95 }), {
    loaded: 6.5 * MB,
    total: 6.8 * MB,
    processing: false,
    estimate: { ...estimate, shown: 1 },
  });
  for (const lang of LANGS)
    assert.equal(itemStageText(lang, "shot", near).stage, nearEndText(lang));
  assert.equal(nearEndText("pt-BR"), "Quase lá");

  const server = itemProgress(shot({ phase: "sending", progress: null }));
  assert.equal(
    itemStageText("pt-BR", "shot", server).line,
    "Processando no servidor",
  );
  const compressing = itemStageText(
    "en",
    "clip",
    itemProgress(
      shot({ phase: "compressing", state: "encoding", progress: 0.42 }),
    ),
    { state: "encoding", progress: 0.42 },
  );
  assert.equal(compressing.stage, "Compressing");
  assert.equal(compressing.line, "Compressing 42%");
});

test("the tray's line: going, the last stretch, the server, finished, failures", () => {
  // How far the batch has gone, always: the share its bar shows, rounded
  // down, and the time left once it is known.
  const going = trayHeadline("pt-BR", base({ secondsLeft: 40 }), null);
  assert.deepEqual(going, {
    title: "Enviando 2 de 3 · 50%",
    detail: "faltam 40 s",
    tone: "working",
  });
  assert.equal(
    plain(trayHeadline("en", base({ fraction: 0.187 }), null).title),
    "Uploading 2 of 3 · 18%",
  );
  assert.equal(
    plain(trayHeadline("es", base(), null).title),
    "Subiendo 2 de 3 · 50 %",
  );
  assert.equal(trayHeadline("pt-BR", base(), null).detail, null);
  // From the first item on, before any time is known: the share is there.
  assert.equal(
    trayHeadline(
      "pt-BR",
      base({ position: 1, published: 0, fraction: 0 }),
      null,
    ).title,
    "Enviando 1 de 3 · 0%",
  );
  // A stall: the time gives way to the stall's words, in the line and the
  // batch's facts alike.
  const stalled = base({ quiet: true });
  assert.equal(
    trayHeadline("pt-BR", stalled, null).detail,
    "Aguardando a conexão",
  );
  assert.equal(batchTimeText("es", stalled), "Esperando la conexión");
  assert.equal(batchTimeText("en", base({ secondsLeft: 40 })), "40 s left");
  assert.equal(
    batchTimeText("en", base({ inFlight: 0, secondsLeft: 40 })),
    null,
  );
  // The last stretch keeps its share; the server's work has none to give.
  assert.equal(
    trayHeadline(
      "pt-BR",
      base({ inFlight: 1, near: true, fraction: 0.962 }),
      null,
    ).title,
    "Quase lá · 96%",
  );
  assert.equal(
    trayHeadline(
      "en",
      base({ inFlight: 1, processing: true, fraction: 0.98 }),
      null,
    ).title,
    processingText("en"),
  );
  // Never 100% while something is still on its way.
  assert.equal(
    trayHeadline("pt-BR", base({ fraction: 0.996 }), null).title,
    "Enviando 2 de 3 · 99%",
  );

  const finished = base({ inFlight: 0, published: 3, position: 3 });
  assert.deepEqual(trayHeadline("pt-BR", finished, null), {
    title: "3 itens publicados",
    detail: null,
    tone: "done",
  });
  assert.equal(
    trayHeadline(
      "pt-BR",
      base({ total: 1, inFlight: 0, published: 1, position: 1 }),
      "clip",
    ).title,
    "Clip publicado",
  );
  const failed = base({ inFlight: 0, published: 1, failed: 2, position: 3 });
  assert.deepEqual(trayHeadline("pt-BR", failed, null), {
    title: "1 de 3 publicados",
    detail: "2 falharam",
    tone: "failed",
  });
  assert.equal(trayHeadline("en", failed, null).detail, "2 failed");
  assert.equal(
    trayHeadline("es", base({ inFlight: 0, failed: 1, published: 2 }), null)
      .detail,
    "1 falló",
  );
  assert.equal(
    trayDoneAnnouncement("pt-BR", failed),
    "Envios concluídos: 1 de 3 publicados, 2 falharam.",
  );
  assert.equal(publishedCountText("en", 1, 2), "1 of 2 posted");

  // The batch's bytes: a total only once every size is known.
  assert.equal(batchBytesText("pt-BR", base()), "2,0 de 6,0 MB");
  assert.equal(batchBytesText("en", base({ sizeKnown: false })), "2.0 MB sent");
  assert.equal(batchBytesText("en", batchProgress([])), null);
});

test("every line of the queue reads in three languages, without an em dash", () => {
  for (const lang of LANGS) {
    const texts = [
      trayLabel(lang),
      trayKeepsGoingText(lang),
      galleryQueuedDiscardText(lang),
      cancelledText(lang, "clip"),
      cancelledText(lang, "shot"),
      cancelItemText(lang, "boss.png", true),
      cancelItemText(lang, "boss.png", false),
      uploadAgainText(lang),
      processingText(lang),
      nearEndText(lang),
      quietText(lang),
      ...Object.values(
        accountChangeText(lang, "switch", {
          cancelled: 2,
          sending: "clip",
          failed: 1,
        }),
      ),
      ...Object.values(
        accountChangeText(lang, "signout", {
          cancelled: 1,
          sending: null,
          failed: 2,
        }),
      ),
      ...Object.values(accountFinishingText(lang, "switch", "clip")),
      ...Object.values(accountFinishingText(lang, "signout", "shot")),
    ];
    for (const text of texts) {
      assert.ok(text.length > 0, lang);
      assert.ok(!text.includes(EM_DASH), `${lang}: ${text}`);
      assert.doesNotMatch(text, /captura/i);
    }
  }
  // Said the way the product says it, not translated word for word.
  assert.match(trayKeepsGoingText("pt-BR"), /continua enquanto você navega/);
  assert.match(trayKeepsGoingText("pt-BR"), /para se a aba for fechada/);
  assert.notEqual(trayKeepsGoingText("en"), trayKeepsGoingText("es"));
  assert.match(cancelledText("pt-BR", "clip"), /confira a sua galeria/);
});

test("the account question says what happens to each item, and only counts what is on its way", () => {
  // One waiting, one being sent, one failed: two on their way, the failed
  // one said apart.
  const switching = accountChangeText("pt-BR", "switch", {
    cancelled: 1,
    sending: "clip",
    failed: 1,
  });
  assert.equal(switching.title, "Mudar de conta agora?");
  assert.equal(
    switching.description,
    "Você tem 2 itens indo para a galeria desta conta. O clip que já está sendo enviado termina antes da troca; se levar mais de 1 minuto, ele é cancelado. Mudar de conta cancela o item que ainda não começou a ser enviado e descarta o item que falhou.",
  );
  assert.equal(switching.confirm, "Cancelar e mudar de conta");
  assert.equal(switching.stay, "Continuar enviando");

  // Only the item being sent: nothing is cancelled, so the button says so.
  const signingOut = accountChangeText("pt-BR", "signout", {
    cancelled: 0,
    sending: "shot",
    failed: 0,
  });
  assert.equal(signingOut.title, "Sair agora?");
  assert.equal(
    signingOut.description,
    "Você tem 1 item indo para a galeria desta conta. O shot que já está sendo enviado termina antes de você sair; se levar mais de 1 minuto, ele é cancelado.",
  );
  assert.equal(signingOut.confirm, "Sair");

  // Only failures: nothing is "indo", and staying is not "Continuar enviando".
  const failedOnly = accountChangeText("en", "switch", {
    cancelled: 0,
    sending: null,
    failed: 2,
  });
  assert.equal(
    failedOnly.description,
    "Switching accounts drops the 2 items that failed.",
  );
  assert.doesNotMatch(failedOnly.description, /on the way/);
  assert.equal(failedOnly.confirm, "Switch accounts");
  assert.equal(failedOnly.stay, "Not now");
  assert.equal(
    accountChangeText("es", "signout", {
      cancelled: 3,
      sending: null,
      failed: 0,
    }).description,
    "Tienes 3 elementos en camino a la galería de esta cuenta. Cerrar sesión cancela los 3 elementos que todavía no empezaron a subirse.",
  );

  // Agreed to, waiting for the item being sent.
  const finishing = accountFinishingText("pt-BR", "switch", "clip");
  assert.equal(finishing.title, "Terminando o envio");
  assert.match(
    finishing.description,
    /^A troca de conta acontece assim que o clip terminar de ser enviado\. Mudar agora cancela esse envio/,
  );
  assert.equal(finishing.confirm, "Mudar agora");
  assert.equal(finishing.stay, "Ficar nesta conta");
  assert.equal(
    accountFinishingText("en", "signout", "shot").confirm,
    "Sign out now",
  );
});
