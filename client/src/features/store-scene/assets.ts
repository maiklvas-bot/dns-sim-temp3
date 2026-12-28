/** Материалы зала. Только ссылки: сами файлы браузер качает, когда они понадобятся. */
import people from "../../assets/live-store/people.bin?url";
import bgAll from "../../assets/live-store/bg/all.webp?url";
import bgTv from "../../assets/live-store/bg/tv.webp?url";
import bgPc from "../../assets/live-store/bg/pc.webp?url";
import bgBig from "../../assets/live-store/bg/big.webp?url";
import bgPh from "../../assets/live-store/bg/ph.webp?url";
import bgAcc from "../../assets/live-store/bg/acc.webp?url";
import bgCash from "../../assets/live-store/bg/cash.webp?url";
import bgOut from "../../assets/live-store/bg/out.webp?url";
import bgWh from "../../assets/live-store/bg/wh.webp?url";
import fallback from "../../assets/live-store/img/hall0.jpg?url";
import client from "../../assets/live-store/img/client.jpg?url";
import director from "../../assets/live-store/img/dir.jpg?url";
import deskFrontDark from "../../assets/live-store/img/desk-front-d.jpg?url";
import deskFrontLight from "../../assets/live-store/img/desk-front-l.jpg?url";
import deskSplitDark from "../../assets/live-store/img/desk-split-d.jpg?url";
import deskSplitLight from "../../assets/live-store/img/desk-split-l.jpg?url";
import angry from "../../assets/live-store/snd/angry.mp3?url";
import chat from "../../assets/live-store/snd/chat.mp3?url";
import hall from "../../assets/live-store/snd/hall.mp3?url";
import note from "../../assets/live-store/snd/note.mp3?url";
import ring from "../../assets/live-store/snd/ring.mp3?url";
import vArtem from "../../assets/live-store/snd/v-artem.mp3?url";
import vArtem2 from "../../assets/live-store/snd/v-artem2.mp3?url";
import vCall from "../../assets/live-store/snd/v-call.mp3?url";
import vNastya from "../../assets/live-store/snd/v-nastya.mp3?url";
import vPeak from "../../assets/live-store/snd/v-peak.mp3?url";
import vcall from "../../assets/live-store/snd/vcall.mp3?url";

export const HALL_ASSETS = {
  people,
  bg: { all: bgAll, tv: bgTv, pc: bgPc, big: bgBig, ph: bgPh, acc: bgAcc, cash: bgCash, out: bgOut, wh: bgWh },
  fallback,
  portraits: { client, director },
  sounds: { angry, hall, "v-artem": vArtem, "v-artem2": vArtem2, "v-nastya": vNastya },
};

/** Фоны стола и сигналы для стола и дашборда (модуль B). */
export const DESK_ASSETS = {
  front: { dark: deskFrontDark, light: deskFrontLight },
  split: { dark: deskSplitDark, light: deskSplitLight },
  sounds: { ring, vcall, note, chat, call: vCall, peak: vPeak },
};
export type HallAssets = typeof HALL_ASSETS;
