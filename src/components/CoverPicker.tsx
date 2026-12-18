import { useRef, useState } from "react";
import { Shuffle, Upload } from "lucide-react";
import { api } from "../api";
import type { CustomCover } from "../types";
import {
  PRESET_COVERS,
  fileToWebpDataUrl,
  resolveCoverUrl,
} from "../utils/covers";

interface Props {
  value: string | null;
  customCovers: CustomCover[];
  onChange: (cover: string | null) => void;
  onCustomUploaded: (added: CustomCover) => void;
  onError: (msg: string) => void;
}

export function CoverPicker({
  value,
  customCovers,
  onChange,
  onCustomUploaded,
  onError,
}: Props) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);

  const allCovers = [
    ...PRESET_COVERS,
    ...customCovers.map((c) => c.id),
  ];

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setUploading(true);
    try {
      const dataUrl = await fileToWebpDataUrl(file);
      const saved = await api.uploadCustomCover(dataUrl);
      onCustomUploaded(saved);
      onChange(saved.id);
    } catch (err) {
      onError(String(err));
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="field">
      <div className="cover-picker-head">
        <label>Фон карточки</label>
        <div className="cover-picker-actions">
          <button
            type="button"
            className={`btn small-btn ${value === null ? "primary" : ""}`}
            onClick={() => onChange(null)}
            title="Случайная при создании"
          >
            <Shuffle size={13} />
            Случайная
          </button>
          <button
            type="button"
            className="btn small-btn"
            disabled={uploading}
            onClick={() => inputRef.current?.click()}
          >
            <Upload size={13} />
            {uploading ? "Конвертация..." : "Загрузить свою"}
          </button>
          <input
            ref={inputRef}
            type="file"
            accept="image/*"
            style={{ display: "none" }}
            onChange={handleFile}
          />
        </div>
      </div>

      <div className="cover-grid">
        {allCovers.map((id) => {
          const url = resolveCoverUrl(id, customCovers);
          if (!url) return null;
          return (
            <button
              key={id}
              type="button"
              className={`cover-thumb ${value === id ? "active" : ""}`}
              onClick={() => onChange(id)}
              title="Выбрать фон"
            >
              <img src={url} alt="" />
            </button>
          );
        })}
      </div>
    </div>
  );
}
