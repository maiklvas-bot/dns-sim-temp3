/** Пользователи: учётные записи и права ролей. Пароли из интерфейса не выдаются. */
import { Check, Minus } from "lucide-react";
import { STAFF_ROLE_ACCESS, type StaffRole } from "@shared/staff-access";
import type { StaffAccounts } from "../hooks/useStaffAccounts";

export default function AdminUsers({ staff }: { staff: StaffAccounts }) {
  const { staffListQuery, accounts, adminCount, evaluatorCount, disabledCount } = staff;
  const numbers = [
    [accounts.length, "всего учётных записей"], [adminCount, "с правами администратора"],
    [evaluatorCount, "оценщиков"], [disabledCount, "отключено"],
  ] as const;

  return (
    <>
      <header className="cab-hd"><div className="cab-hd-title"><h1>Пользователи</h1><small>Учётные записи и права ролей</small></div></header>
      {staffListQuery.isLoading ? <p className="cab-mute">Загрузка учётных записей…</p>
        : staffListQuery.isError ? <div className="cab-note cab-note-bad" role="alert">Не удалось загрузить список пользователей.</div>
          : (
            <>
              <div className="cab-nums">
                {numbers.map(([value, label]) => <span key={label} className="cab-row"><b className="cab-n">{value}</b><span className="cab-mute">{label}</span></span>)}
              </div>
              <section className="cab-pn">
                <h2>Заведённые пользователи</h2>
                <div className="cab-tbl-wrap">
                  <table>
                    <thead><tr><th scope="col">Имя</th><th scope="col">Логин</th><th scope="col">Роль</th><th scope="col">Состояние</th></tr></thead>
                    <tbody>
                      {accounts.map((account) => (
                        <tr key={`${account.role}-${account.id}`}>
                          <td><b>{account.displayName}</b></td>
                          <td>{account.username}</td>
                          <td>{STAFF_ROLE_ACCESS[account.role].title}</td>
                          <td><span className={`cab-chip ${account.isActive ? "cab-ok" : ""}`}>{account.isActive ? "Активна" : "Отключена"}</span></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <small>Учётные записи заводятся на стенде командой <code>npm run staff:create</code>. Из интерфейса пароли не выдаются и не показываются.</small>
              </section>
              <div className="cab-equal cab-col2">
                {(Object.keys(STAFF_ROLE_ACCESS) as StaffRole[]).map((role) => {
                  const access = STAFF_ROLE_ACCESS[role];
                  return (
                    <section key={role} className="cab-pn">
                      <h2>{access.title}</h2>
                      <small>{access.summary}</small>
                      <b>Может</b>
                      {access.allowed.map((text) => <span key={text} className="cab-row"><span className="cab-ok"><Check /></span><span>{text}</span></span>)}
                      <b>Не может</b>
                      {access.denied.length > 0
                        ? access.denied.map((text) => <span key={text} className="cab-row"><span className="cab-mute"><Minus /></span><span>{text}</span></span>)
                        : <p className="cab-mute">Ограничений нет — полный доступ.</p>}
                    </section>
                  );
                })}
              </div>
            </>
          )}
    </>
  );
}
