/** Служебный вход в новом виде. */
import { Loader2 } from "lucide-react";
import { ProductFooter } from "@/components/product-footer";
import { BRAND_ASSETS } from "@/lib/brand-assets";
import type { useStaffLogin } from "@/hooks/useStaffLogin";
import { CabLogo, CabShell, onTabKeys } from "./CabShell";
import { ArtPanel } from "./JoinCab";

const ROLES = [["evaluator", "Оценщик"], ["admin", "Администратор"]] as const;

export default function StaffLoginCab({ login, onBack }: { login: ReturnType<typeof useStaffLogin>; onBack: () => void }) {
  const { role, setRole, username, setUsername, password, setPassword, fieldErrors, setFieldErrors, error, setError, loading, handleSubmit } = login;
  return (
    <CabShell entry>
      <div className="cab-join">
        <div className="cab-join-body">
          <CabLogo />
          <main className="cab-join-main cab-pn" style={{ maxWidth: 480 }}>
            <h1>Служебный вход</h1>
            <p className="cab-mute">{role === "evaluator" ? "Оценщик сопровождает запуск сессии." : "Администратор поддерживает рабочую среду."}</p>
            <div className="cab-sg" role="tablist" aria-label="Роль доступа">
              {ROLES.map(([id, label], index) => (
                <button key={id} type="button" role="tab" id={`role-tab-${id}`} aria-controls="role-panel" aria-selected={role === id} tabIndex={role === id ? 0 : -1}
                  onKeyDown={(event) => onTabKeys(event, index, ROLES.length, (next) => setRole(ROLES[next][0]))} className={role === id ? "cab-on" : undefined} onClick={() => setRole(id)} disabled={loading}>
                  {label}
                </button>
              ))}
            </div>
            <form className="cab-stack" onSubmit={handleSubmit} noValidate role="tabpanel" id="role-panel" aria-labelledby={`role-tab-${role}`}>
              <label className="cab-label">
                <span>Логин</span>
                <input
                  className="cab-field"
                  value={username}
                  onChange={(event) => {
                    setUsername(event.target.value);
                    if (error) setError("");
                    if (fieldErrors.username) setFieldErrors((current) => ({ ...current, username: undefined }));
                  }}
                  disabled={loading}
                  autoComplete="username"
                  autoFocus
                  aria-invalid={Boolean(fieldErrors.username)}
                  data-testid="staff-login-username"
                />
              </label>
              <label className="cab-label">
                <span>Пароль</span>
                <input
                  type="password"
                  className="cab-field"
                  value={password}
                  onChange={(event) => {
                    setPassword(event.target.value);
                    if (error) setError("");
                    if (fieldErrors.password) setFieldErrors((current) => ({ ...current, password: undefined }));
                  }}
                  disabled={loading}
                  autoComplete="current-password"
                  aria-invalid={Boolean(fieldErrors.password)}
                  data-testid="staff-login-password"
                />
              </label>
              {error && <p className="cab-bad" role="alert"><b>{error}</b></p>}
              <div className="cab-row">
                <button type="submit" className="cab-btn cab-primary" disabled={loading} data-testid="staff-login-submit">
                  {loading ? <><Loader2 className="cab-spin" />Вход…</> : "Войти"}
                </button>
                <button type="button" className="cab-btn cab-text" onClick={onBack} disabled={loading}>Назад</button>
              </div>
            </form>
          </main>
          <small>Оценщик готовит и ведёт смены. Администратор настраивает содержание.</small>
          <ProductFooter version="" />
        </div>
        <ArtPanel image={BRAND_ASSETS.heroes.alienPoint} alt="Помощник DNS" />
      </div>
    </CabShell>
  );
}
