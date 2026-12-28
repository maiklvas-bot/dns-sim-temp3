/** Выбор файла своей кнопкой: системная подпись поля зависит от языка браузера. */
import { useState } from "react";
import { Upload } from "lucide-react";

export default function FileButton({ label, accept, disabled, testId, onFile }: {
  label: string;
  accept: string;
  disabled?: boolean;
  testId?: string;
  onFile: (file: File) => void | Promise<void>;
}) {
  const [name, setName] = useState("");
  return (
    <div className="cab-label">
      <span>{label}</span>
      <div className="adm-pick">
        <label className="cab-btn">
          <Upload />Выбрать файл
          <input type="file" className="adm-pick-input" accept={accept} disabled={disabled} data-testid={testId} aria-label={label}
            onChange={async (event) => {
              const file = event.target.files?.[0];
              if (!file) return;
              setName(file.name);
              await onFile(file);
            }} />
        </label>
        <small>{name || "Файл не выбран"}</small>
      </div>
    </div>
  );
}
