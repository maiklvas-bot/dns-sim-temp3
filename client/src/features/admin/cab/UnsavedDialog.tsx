/** Уход с экрана с несохранёнными правками: остаться или выбросить их. */
import { CabDialog } from "../../cabinet/CabDialog";
import { CabTheme } from "../../cabinet/CabShell";

export default function UnsavedDialog({ onStay, onLeave }: { onStay: () => void; onLeave: () => void }) {
  return (
    <CabTheme>
      <CabDialog title="Уйти без сохранения?" description="Изменения на этом экране не сохранены и пропадут." onClose={onStay} testId="adm-unsaved">
        <div className="cab-row cab-end">
          <button type="button" className="cab-btn" onClick={onStay} data-testid="adm-stay">Остаться</button>
          <button type="button" className="cab-btn cab-danger" onClick={onLeave} data-testid="adm-leave">Уйти без сохранения</button>
        </div>
      </CabDialog>
    </CabTheme>
  );
}
