/** Главная и вход участника в новом виде: код и почта прямо на странице. */
import type { FormEvent } from "react";
import { ArrowLeft, BookOpen, Hexagon, Loader2, Moon, Sun, UserRound } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { ProductFooter } from "@/components/product-footer";
import { BRAND_ASSETS, hideMissingBrandAsset } from "@/lib/brand-assets";
import type { useJoinByCode } from "@/hooks/useJoinByCode";
import { CabLogo, CabShell, TipButton, useCabScope } from "./CabShell";

export interface JoinCabProps {
  join: ReturnType<typeof useJoinByCode>;
  briefingHtml: string;
  onSubmit: () => void;
  onStaffLogin: () => void;
  onManual: () => void;
  /** Только на /student: возврат на главную. */
  onBack?: () => void;
}

export function ArtPanel({ image, alt }: { image: string; alt: string }) {
  const { light, toggleTheme } = useCabScope();
  return (
    <div className="cab-art">
      <TipButton tip={light ? "Включить тёмную тему" : "Включить светлую тему"} className="cab-btn cab-square cab-art-theme" onClick={toggleTheme}>
        {light ? <Moon /> : <Sun />}
      </TipButton>
      <img src={image} alt={alt} onError={hideMissingBrandAsset} />
    </div>
  );
}

function Briefing({ html }: { html: string }) {
  const { scope } = useCabScope();
  return (
    <Dialog>
      <DialogTrigger asChild>
        <button type="button" className="cab-btn cab-text"><BookOpen />Инструкция</button>
      </DialogTrigger>
      <DialogContent className={`${scope} cab-dialog max-w-3xl`}>
        <div className="max-h-[75vh] overflow-y-auto pr-2">
          <DialogHeader className="pb-4 text-left">
            <DialogTitle>Инструкция для космонавта</DialogTitle>
            <DialogDescription className="cab-mute">Коротко о том, как устроена симуляция, что влияет на результат и что вы увидите на экране.</DialogDescription>
          </DialogHeader>
          {html.trim()
            ? <div className="cab-rich" dangerouslySetInnerHTML={{ __html: html }} />
            : <p className="cab-mute">Инструкция пока не загружена. Обратитесь к оценщику или администратору, чтобы проверить контент симуляции.</p>}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function JoinBody({ join, briefingHtml, onSubmit, onStaffLogin, onManual, onBack }: JoinCabProps) {
  const { accessCode, setAccessCode, participantEmail, setParticipantEmail, joinError, isJoining } = join;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!isJoining) onSubmit();
  };
  return (
    <div className="cab-join cab-welcome">
      <div className="cab-join-body">
        <CabLogo />
        <main className="cab-join-main cab-pn">
          <h1>Рабочая Симуляция</h1>
          <p className="cab-mute">Ты в роли руководителя, тебя ждут интересные задачи и атмосфера рабочего пространства.</p>
          <form className="cab-stack" onSubmit={submit} noValidate data-testid="role-participant">
            <div className="cab-pair">
              <label htmlFor="cab-access-code">Код от оценщика</label>
              <div className={`cab-code${joinError ? " cab-code-error" : ""}`}>
                {Array.from({ length: 6 }, (_, index) => (
                  <span key={index} className={index === Math.min(accessCode.length, 5) ? "cab-caret" : undefined} aria-hidden="true">{accessCode[index] ?? ""}</span>
                ))}
                <input
                  id="cab-access-code"
                  value={accessCode}
                  onChange={(event) => setAccessCode(event.target.value.toUpperCase())}
                  maxLength={6}
                  autoFocus
                  autoComplete="off"
                  spellCheck={false}
                  aria-invalid={Boolean(joinError)}
                  data-testid="student-live-access-code"
                />
              </div>
            </div>
            {joinError && <p className="cab-bad" role="alert"><b>{joinError}</b></p>}
            <div className="cab-row">
              <input
                type="email"
                className="cab-field"
                value={participantEmail}
                onChange={(event) => setParticipantEmail(event.target.value)}
                placeholder="Корпоративная почта (необязательно)"
                aria-label="Корпоративная почта, необязательно"
                data-testid="student-participant-email"
              />
              <button type="submit" className="cab-btn cab-primary" disabled={isJoining} data-testid="student-join-live-session">
                {isJoining ? <><Loader2 className="cab-spin" />Подключаем...</> : "Войти в сессию"}
              </button>
            </div>
            <small>Почта нужна для обратной связи и дальнейшей коммуникации по итогам.</small>
          </form>
        </main>
        <div className="cab-row cab-wrap">
          {onBack && <button type="button" className="cab-btn cab-text" onClick={onBack} data-testid="back-to-role-select"><ArrowLeft />Назад</button>}
          <Briefing html={briefingHtml} />
          <button type="button" className="cab-btn cab-text" onClick={onManual}><Hexagon />Институт ЗРД</button>
          <button type="button" className="cab-btn cab-text" onClick={onStaffLogin}><UserRound />Служебный вход</button>
        </div>
        <ProductFooter version="v4.3" licenses />
      </div>
      <ArtPanel image={BRAND_ASSETS.heroes.alienWelcome} alt="Помощник DNS приветствует участника" />
    </div>
  );
}

export default function JoinCab(props: JoinCabProps) {
  return (
    <CabShell entry>
      <JoinBody {...props} />
    </CabShell>
  );
}
