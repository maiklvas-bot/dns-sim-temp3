/** Матч ЗРД в новом виде: настройка запуска, коды и наблюдение. */
import { AlertTriangle, Copy, Crown, Loader2, Pause, Play, Users } from "lucide-react";
import type { Difficulty } from "@shared/zrd/types";
import type { AiLevel, KpiId, MissionMode, RrsId, SwanFrequency, WinMode } from "@shared/zrd/match-types";
import { KPI_IDS, RRS_ALL, RRS_LABEL, RRS_PROFILES } from "@shared/zrd/match-types";
import { KPI_LABEL } from "@shared/zrd/kpi";
import { SCENARIOS, SCENARIO_IDS } from "@shared/zrd/content-scenarios";
import { MISSION_CATALOG, getMission } from "@shared/zrd/content-missions";
import { BLACK_SWANS } from "@shared/zrd/content-swans";
import { AI_LEVEL_LABEL } from "@/features/zrd/zrd-player-scenarios";
import type { CreatedMatchSeat } from "@/features/zrd/zrd-match-api";
import type { ZrdLaunchState } from "@/features/assessor/hooks/useZrdLaunch";
import { joinLink, useZrdMonitor } from "@/features/assessor/hooks/useZrdMonitor";
import type { SeatMode } from "@/features/assessor/hooks/zrd-types";
import { Segmented } from "./CabDialog";
import { TipButton } from "./CabShell";
import { Switch } from "./controls";

const SWANS = [["off", "Выключены"], ["rare", "Редко"], ["standard", "Стандарт"], ["storm", "Шторм"]] as const;
const SEATS = [["human", "Человек"], ["ai", "ИИ"], ["off", "Пусто"]] as const;

export function ZrdSetup({ zrd, knownNames }: { zrd: ZrdLaunchState; knownNames: string[] }) {
  const canRace = zrd.winMode === "race";
  return (
    <>
      <header className="cab-hd">
        <div className="cab-hd-title">
          <h1>Матч ЗРД</h1>
          <small>Институт ЗРД · Покорение новых территорий · 4 квартала (12 месячных тактов)</small>
        </div>
        <a className="cab-btn" href="/#/zrd/manual" target="_blank" rel="noreferrer">Инструкция к игре</a>
      </header>

      <section className="cab-pn">
        <h2>1. Сценарий</h2>
        <div className="cab-equal cab-col4">
          {SCENARIO_IDS.map((id) => (
            <button key={id} type="button" className={`cab-tile${zrd.scenario === id ? " cab-on" : ""}`} aria-pressed={zrd.scenario === id} onClick={() => zrd.pickScenario(id)} data-testid={`zrd-scenario-${id}`}>
              <b>{SCENARIOS[id].title}</b><small>{SCENARIOS[id].tagline}</small>
            </button>
          ))}
        </div>
        <div className="cab-row cab-wrap">
          <b>Сложность</b>
          <Segmented label="Сложность" value={zrd.difficulty} options={([1, 2, 3, 4, 5] as Difficulty[]).map((level) => [level, String(level)] as const)} onChange={zrd.setDifficulty} />
          <b>Режим победы</b>
          <Segmented<WinMode> label="Режим победы" value={zrd.winMode} options={[["year", "По итогам года"], ["race", "Гонка к цели"]]} onChange={zrd.setWinMode} />
        </div>
      </section>

      <section className="cab-pn">
        <h2>2. Состав стола (4 РРС)</h2>
        <div className="cab-equal cab-col4">
          {zrd.seats.map((seat, index) => (
            <div key={index} className="cab-tile" data-testid={`zrd-seat-${index}`}>
              <select className="cab-field" value={seat.rrsId} onChange={(event) => zrd.updateSeat(index, { rrsId: event.target.value as RrsId })} aria-label={`РРС места ${index + 1}`}>
                {RRS_ALL.filter((id) => id === seat.rrsId || !zrd.seats.some((other, j) => j !== index && other.rrsId === id)).map((id) => <option key={id} value={id}>{RRS_LABEL[id]}</option>)}
              </select>
              <Segmented<SeatMode> label={`Контроллер ${RRS_LABEL[seat.rrsId]}`} value={seat.mode} options={SEATS} onChange={(mode) => zrd.updateSeat(index, { mode })} />
              {seat.mode === "human" && (knownNames.length > 0 ? (
                <select className="cab-field" value={knownNames.includes(seat.name) ? seat.name : ""} onChange={(event) => zrd.updateSeat(index, { name: event.target.value })} aria-label={`Выбор игрока ${RRS_LABEL[seat.rrsId]}`}>
                  <option value="" disabled>— выбор игрока —</option>
                  {knownNames.map((name) => <option key={name} value={name}>{name}</option>)}
                </select>
              ) : <small className="cab-warn">Сначала добавьте участников на экране «Новая смена»</small>)}
              {seat.mode === "ai" && (
                <select className="cab-field" value={seat.aiLevel} onChange={(event) => zrd.updateSeat(index, { aiLevel: Number(event.target.value) as AiLevel })} aria-label={`Уровень ИИ ${RRS_LABEL[seat.rrsId]}`}>
                  {([1, 2, 3, 4, 5] as AiLevel[]).map((level) => <option key={level} value={level}>{level} — {AI_LEVEL_LABEL[level]}</option>)}
                </select>
              )}
              {RRS_PROFILES[seat.rrsId]?.tweak && <small>{RRS_PROFILES[seat.rrsId].tagline}</small>}
              {seat.mode === "human" && <small>Фигурку и почту участник укажет сам при входе по коду</small>}
            </div>
          ))}
        </div>
        <small>Если людей за столом больше одного, каждый при входе по коду сам выбирает РРС.</small>
      </section>

      <section className="cab-pn">
        <div className="cab-row cab-wrap">
          <h2>3. Миссии</h2>
          <Segmented<MissionMode> label="Режим миссий" value={zrd.missionMode} options={[["auto", "По сценарию"], ["manual", "Вручную"]]} onChange={zrd.setMissionMode} />
        </div>
        <div className="cab-equal cab-col3">
          {MISSION_CATALOG.map((mission) => {
            const checked = zrd.missionIds.includes(mission.id);
            const key = canRace && zrd.keyMissionId === mission.id;
            return (
              <div key={mission.id} className="cab-tile">
                <div className="cab-row">
                  <label className="cab-row cab-check cab-sp">
                    <input type="checkbox" checked={checked} disabled={zrd.missionMode === "auto"} onChange={() => zrd.toggleMission(mission.id)} />
                    <span className="cab-pair"><span>{mission.label}</span><small>до {mission.quarterTargets[3]}%</small></span>
                  </label>
                  {canRace && checked && (
                    <TipButton tip="Сделать ключевой (гонка)" className={`cab-btn cab-square${key ? " cab-pressed" : ""}`} aria-pressed={key} aria-label={`Ключевая миссия: ${mission.label}`} onClick={() => zrd.setKeyMissionId(mission.id)}><Crown /></TipButton>
                  )}
                </div>
              </div>
            );
          })}
        </div>
        {canRace && (
          <div className="cab-stack">
            <small>Побеждает первый, кто дотянет показатель миссии с короной до цели: {getMission(zrd.keyMissionId)?.quarterTargets[3] ?? "—"}% {KPI_LABEL[getMission(zrd.keyMissionId)?.kpi ?? "sales_growth"]}.</small>
            <div className="cab-row cab-wrap">
              <Switch label="Своя цель финиша" checked={zrd.customRaceTarget} onChange={zrd.setCustomRaceTarget} />
              <span>Своя цель финиша</span>
              {zrd.customRaceTarget && (
                <>
                  <select className="cab-field cab-search" value={zrd.raceTargetKpi} onChange={(event) => zrd.setRaceTargetKpi(event.target.value as KpiId)} aria-label="Целевой KPI гонки">
                    {KPI_IDS.map((kpi) => <option key={kpi} value={kpi}>{KPI_LABEL[kpi]}</option>)}
                  </select>
                  <input type="number" className="cab-field cab-short" min={1} max={100} value={zrd.raceTargetValue} onChange={(event) => zrd.setRaceTargetValue(Math.max(1, Math.min(100, Number(event.target.value) || 1)))} aria-label="Целевое значение KPI (1-100)" />
                  <span>%</span>
                </>
              )}
            </div>
          </div>
        )}
      </section>

      <section className="cab-pn">
        <h2>4. Чёрные лебеди</h2>
        <Segmented<SwanFrequency> label="Частота чёрных лебедей" value={zrd.swanFrequency} options={SWANS} onChange={zrd.setSwanFrequency} />
        <small>Локальные бьют по одной РРС, глобальные — по всем. Во время матча лебедя можно запустить вручную.</small>
      </section>

      <section className="cab-pn">
        <h2>5. Темп партии</h2>
        <label className="cab-row cab-wrap">
          <span>Минут на такт (месяц)</span>
          <input type="range" className="cab-range" min={2} max={15} value={zrd.minutesPerTick} onChange={(event) => zrd.setMinutesPerTick(Number(event.target.value))} aria-label="Минут на такт" />
          <b className="cab-n">{zrd.minutesPerTick} мин</b>
        </label>
        <small>12 тактов × {zrd.minutesPerTick} мин ≈ {Math.round(12 * zrd.minutesPerTick / 60 * 10) / 10} ч. Не походившие к дедлайну пропускают ход.</small>
      </section>

      {zrd.error && <div className="cab-note cab-note-bad" role="alert">{zrd.error}</div>}
      <div className="cab-row cab-end">
        <small>Активных столов: {zrd.activeSeats} · Людей: {zrd.humanSeats.length}</small>
        <button type="button" className="cab-btn cab-primary" onClick={zrd.handleCreate} disabled={!zrd.canCreate || zrd.creating} data-testid="zrd-create">
          {zrd.creating ? <><Loader2 className="cab-spin" />Создаём матч…</> : <><Play />Создать матч</>}
        </button>
      </div>
    </>
  );
}

/** Коды участников и управление матчем; стоит и на экране после создания, и в окне из «Смен». */
export function ZrdMatch({ matchId, seats, knownNames }: { matchId: number; seats: CreatedMatchSeat[]; knownNames: string[] }) {
  const m = useZrdMonitor(matchId, seats);
  const obs = m.obs;
  return (
    <div className="cab-stack cab-gap" data-testid="zrd-match">
      <div className="cab-row cab-wrap"><h3 className="cab-sp">Коды входа участников</h3><span className="cab-chip">Код сессии #{matchId}</span></div>
      {m.humanSeats.length === 0 && <p className="cab-mute">Людей за столом нет — матч играют ИИ.</p>}
      {m.humanSeats.map((seat) => (
        <div key={seat.seatIdx} className="cab-row cab-wrap cab-line">
          <span className="cab-pair cab-sp"><b>{RRS_LABEL[seat.rrsId]}</b><small>{seat.participantName}</small></span>
          <b className="cab-n">{seat.accessCode}</b>
          <button type="button" className="cab-btn" onClick={() => m.copy(seat.accessCode ?? "", `code-${seat.seatIdx}`)}><Copy />{m.copied === `code-${seat.seatIdx}` ? "Скопировано" : "Код"}</button>
          <button type="button" className="cab-btn" onClick={() => m.copy(joinLink(matchId, seat.accessCode ?? ""), `link-${seat.seatIdx}`)}><Copy />{m.copied === `link-${seat.seatIdx}` ? "Скопировано" : "Ссылка"}</button>
        </div>
      ))}

      {m.attachableSeats.length > 0 && (
        <div>
          <h3>Подключить игрока</h3>
          <small>Игрок начнёт со следующего месяца.</small>
          {m.attachableSeats.map((seat) => (
            <div key={seat.seatIdx} className="cab-row cab-wrap cab-line">
              <span className="cab-pair cab-sp"><b>{RRS_LABEL[seat.rrsId]}</b><small>{seat.controllerKind === "ai" ? `сейчас ${obs?.observer.seats.find((item) => item.seatIdx === seat.seatIdx)?.name ?? "ИИ"}` : "сейчас пусто"}</small></span>
              {knownNames.length > 0 ? (
                <select className="cab-field cab-search" value={m.attachNames[seat.seatIdx] ?? ""} onChange={(event) => m.setAttachNames((current) => ({ ...current, [seat.seatIdx]: event.target.value }))} aria-label={`Выбор игрока для ${RRS_LABEL[seat.rrsId]}`}>
                  <option value="" disabled>— выбор игрока —</option>
                  {knownNames.map((name) => <option key={name} value={name}>{name}</option>)}
                </select>
              ) : <small>Добавьте участников на экране «Новая смена»</small>}
              <button type="button" className="cab-btn" disabled={!(m.attachNames[seat.seatIdx] ?? "").trim() || m.attaching === seat.seatIdx} onClick={() => m.attach(seat.seatIdx)}>
                {m.attaching === seat.seatIdx ? <Loader2 className="cab-spin" /> : <Users />}Подключить
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="cab-row cab-wrap">
        <h3 className="cab-sp">Наблюдение</h3>
        {obs && <small>Кв {obs.observer.quarter} · Месяц {obs.observer.tick}/12 · {obs.status === "completed" ? "завершён" : obs.paused ? "пауза" : "идёт"}</small>}
      </div>
      {!obs ? <p className="cab-mute">Загружаем состояние…</p> : (
        <>
          <div className="cab-equal cab-col4">
            {obs.observer.seats.map((seat) => (
              <div key={seat.seatIdx} className="cab-tile">
                <b>{RRS_LABEL[seat.rrsId as RrsId]}</b>
                <small>{seat.name}{seat.controllerKind !== "off" && (seat.passed ? " · ход сделан" : " · ходит")}</small>
                <span className="cab-n">Продажи {seat.kpi.sales_growth}%</span>
                <span className="cab-n">Сервис {seat.kpi.service_level}%</span>
                <span className="cab-n">Охват {seat.kpi.market_coverage}%</span>
              </div>
            ))}
          </div>
          {obs.status !== "completed" && (
            <div className="cab-row cab-wrap">
              <b className="cab-row"><AlertTriangle className="cab-bad" />Лебедь вручную</b>
              <select className="cab-field cab-search" value={m.swanId} onChange={(event) => m.setSwanId(event.target.value)} aria-label="Чёрный лебедь">
                {BLACK_SWANS.map((swan) => <option key={swan.id} value={swan.id}>{swan.title}</option>)}
              </select>
              <select className="cab-field cab-search" value={m.swanTarget} onChange={(event) => m.setSwanTarget(event.target.value as RrsId | "all")} aria-label="Цель лебедя">
                <option value="all">Все РРС</option>
                {obs.observer.seats.map((seat) => <option key={seat.rrsId} value={seat.rrsId}>{RRS_LABEL[seat.rrsId as RrsId]}</option>)}
              </select>
              <button type="button" className="cab-btn" onClick={m.triggerSwan}>Запустить</button>
              <button type="button" className="cab-btn" onClick={m.togglePause}>{obs.paused ? <><Play />Возобновить</> : <><Pause />Пауза</>}</button>
            </div>
          )}
          {obs.status === "completed" && obs.results.length > 0 && (
            <div>
              <h3>Итоги</h3>
              {obs.results.map((result) => {
                const seat = obs.observer.seats.find((item) => item.seatIdx === result.seatIdx);
                return (
                  <div key={result.seatIdx} className="cab-row cab-line">
                    {result.isWinner && <Crown className="cab-warn" />}
                    <b>{seat ? RRS_LABEL[seat.rrsId as RrsId] : `Место ${result.seatIdx}`}</b>
                    <span className="cab-sp cab-mute">{seat?.name}</span>
                    <b className="cab-n">ТР {result.tr}</b>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}
      {m.actionMsg && <p role="status">{m.actionMsg}</p>}
    </div>
  );
}
