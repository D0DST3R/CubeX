import type { GameOptions } from "../types";

interface Props {
  value: GameOptions;
  onChange: (next: GameOptions) => void;
}

const MC_LANGUAGES: { code: string; name: string }[] = [
  { code: "ru_ru", name: "Русский (ru_ru)" },
  { code: "en_us", name: "English (US) (en_us)" },
  { code: "en_gb", name: "English (UK) (en_gb)" },
  { code: "uk_ua", name: "Українська (uk_ua)" },
  { code: "be_by", name: "Беларуская (be_by)" },
  { code: "kk_kz", name: "Қазақша (kk_kz)" },
  { code: "de_de", name: "Deutsch (de_de)" },
  { code: "fr_fr", name: "Français (fr_fr)" },
  { code: "es_es", name: "Español (España) (es_es)" },
  { code: "es_mx", name: "Español (México) (es_mx)" },
  { code: "it_it", name: "Italiano (it_it)" },
  { code: "pt_br", name: "Português (Brasil) (pt_br)" },
  { code: "pt_pt", name: "Português (Portugal) (pt_pt)" },
  { code: "pl_pl", name: "Polski (pl_pl)" },
  { code: "cs_cz", name: "Čeština (cs_cz)" },
  { code: "sk_sk", name: "Slovenčina (sk_sk)" },
  { code: "tr_tr", name: "Türkçe (tr_tr)" },
  { code: "nl_nl", name: "Nederlands (nl_nl)" },
  { code: "sv_se", name: "Svenska (sv_se)" },
  { code: "no_no", name: "Norsk (no_no)" },
  { code: "da_dk", name: "Dansk (da_dk)" },
  { code: "fi_fi", name: "Suomi (fi_fi)" },
  { code: "hu_hu", name: "Magyar (hu_hu)" },
  { code: "ro_ro", name: "Română (ro_ro)" },
  { code: "bg_bg", name: "Български (bg_bg)" },
  { code: "el_gr", name: "Ελληνικά (el_gr)" },
  { code: "ja_jp", name: "日本語 (ja_jp)" },
  { code: "ko_kr", name: "한국어 (ko_kr)" },
  { code: "zh_cn", name: "简体中文 (zh_cn)" },
  { code: "zh_tw", name: "繁體中文 (zh_tw)" },
  { code: "ar_sa", name: "العربية (ar_sa)" },
  { code: "he_il", name: "עברית (he_il)" },
  { code: "th_th", name: "ไทย (th_th)" },
  { code: "vi_vn", name: "Tiếng Việt (vi_vn)" },
  { code: "id_id", name: "Bahasa Indonesia (id_id)" },
  { code: "hi_in", name: "हिन्दी (hi_in)" },
];

interface RangeRowProps {
  label: string;
  hint: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  displayValue: string;
  onChange: (v: number) => void;
}

function RangeRow({
  label,
  hint,
  value,
  min,
  max,
  step = 1,
  displayValue,
  onChange,
}: RangeRowProps) {
  const pct = ((value - min) / (max - min)) * 100;
  return (
    <div className="setting-row">
      <div className="setting-meta">
        <div className="setting-label">{label}</div>
        <div className="setting-hint">{hint}</div>
      </div>
      <div className="setting-control range-control">
        <input
          type="range"
          className="styled-range"
          min={min}
          max={max}
          step={step}
          value={value}
          style={{ "--range-pct": `${pct}%` } as React.CSSProperties}
          onChange={(e) => onChange(Number(e.target.value))}
        />
        <span className="value-badge num">{displayValue}</span>
      </div>
    </div>
  );
}

interface SegmentedOption<T extends string | number> {
  value: T;
  label: string;
}

function SegmentedRow<T extends string | number>({
  label,
  hint,
  value,
  options,
  onChange,
}: {
  label: string;
  hint: string;
  value: T;
  options: SegmentedOption<T>[];
  onChange: (v: T) => void;
}) {
  return (
    <div className="setting-row">
      <div className="setting-meta">
        <div className="setting-label">{label}</div>
        <div className="setting-hint">{hint}</div>
      </div>
      <div className="setting-control">
        <div className="segmented">
          {options.map((opt) => (
            <button
              key={String(opt.value)}
              type="button"
              className={`seg-btn ${value === opt.value ? "active" : ""}`}
              onClick={() => onChange(opt.value)}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

function SwitchRow({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string;
  hint: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <div className="setting-row">
      <div className="setting-meta">
        <div className="setting-label">{label}</div>
        <div className="setting-hint">{hint}</div>
      </div>
      <div className="setting-control">
        <label className="switch">
          <input
            type="checkbox"
            checked={checked}
            onChange={(e) => onChange(e.target.checked)}
          />
          <span className="slider" />
        </label>
      </div>
    </div>
  );
}

export function OptionsEditor({ value, onChange }: Props) {
  const set = <K extends keyof GameOptions>(key: K, val: GameOptions[K]) => {
    onChange({ ...value, [key]: val });
  };

  return (
    <div className="settings-groups">
      <div className="setting-group">
        <div className="group-title">Графика и экран (options.txt)</div>

        <div className="setting-row">
          <div className="setting-meta">
            <div className="setting-label">Язык игры</div>
            <div className="setting-hint">Все доступные языки Minecraft</div>
          </div>
          <div className="setting-control">
            <select
              className="styled-select"
              value={value.lang}
              onChange={(e) => set("lang", e.target.value)}
            >
              {MC_LANGUAGES.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <SegmentedRow
          label="Качество графики"
          hint="Прозрачность листвы, тени и эффекты"
          value={value.graphicsMode}
          options={[
            { value: 0, label: "Быстрая" },
            { value: 1, label: "Детальная" },
            { value: 2, label: "Fabulous" },
          ]}
          onChange={(v) => set("graphicsMode", v)}
        />

        <RangeRow
          label="Дальность прорисовки"
          hint="Видимые чанки вокруг игрока"
          value={value.renderDistance}
          min={2}
          max={32}
          displayValue={`${value.renderDistance} ч.`}
          onChange={(v) => set("renderDistance", v)}
        />

        <RangeRow
          label="Дальность симуляции"
          hint="Радиус обновления мобов и механизмов"
          value={value.simulationDistance}
          min={5}
          max={32}
          displayValue={`${value.simulationDistance} ч.`}
          onChange={(v) => set("simulationDistance", v)}
        />

        <RangeRow
          label="Дальность сущностей"
          hint="Расстояние видимости мобов и игроков"
          value={value.entityDistanceScaling}
          min={0.5}
          max={5}
          step={0.25}
          displayValue={`${Math.round(value.entityDistanceScaling * 100)}%`}
          onChange={(v) => set("entityDistanceScaling", v)}
        />

        <RangeRow
          label="Ограничение FPS"
          hint="Максимум кадров в секунду (260 - без лимита)"
          value={value.maxFps}
          min={30}
          max={260}
          step={10}
          displayValue={value.maxFps >= 260 ? "∞" : `${value.maxFps}`}
          onChange={(v) => set("maxFps", v)}
        />

        <RangeRow
          label="Поле зрения (FOV)"
          hint="Угол обзора камеры в игре"
          value={value.fov}
          min={-1}
          max={1}
          step={0.05}
          displayValue={`${Math.round(70 + value.fov * 40)}°`}
          onChange={(v) => set("fov", v)}
        />

        <SegmentedRow
          label="Облака"
          hint="Стиль отрисовки облаков на небе"
          value={value.renderClouds}
          options={[
            { value: "false", label: "Выкл" },
            { value: "fast", label: "Быстрые" },
            { value: "true", label: "Объёмные" },
          ]}
          onChange={(v) => set("renderClouds", v)}
        />

        <SegmentedRow
          label="Частицы"
          hint="Количество частиц от факелов, зелий и взрывов"
          value={value.particles}
          options={[
            { value: 0, label: "Все" },
            { value: 1, label: "Меньше" },
            { value: 2, label: "Минимум" },
          ]}
          onChange={(v) => set("particles", v)}
        />

        <SegmentedRow
          label="Масштаб интерфейса"
          hint="Размер меню, хотбара и инвентаря"
          value={value.guiScale}
          options={[
            { value: 0, label: "Авто" },
            { value: 1, label: "1" },
            { value: 2, label: "2" },
            { value: 3, label: "3" },
            { value: 4, label: "4" },
          ]}
          onChange={(v) => set("guiScale", v)}
        />

        <RangeRow
          label="Уровни мипмаппинга"
          hint="Сглаживание далёких текстур"
          value={value.mipmapLevels}
          min={0}
          max={4}
          displayValue={`${value.mipmapLevels}`}
          onChange={(v) => set("mipmapLevels", v)}
        />

        <RangeRow
          label="Сглаживание биомов"
          hint="Плавность перехода цвета травы и воды"
          value={value.biomeBlendRadius}
          min={0}
          max={7}
          displayValue={`${value.biomeBlendRadius * 2 + 1}×${value.biomeBlendRadius * 2 + 1}`}
          onChange={(v) => set("biomeBlendRadius", v)}
        />

        <RangeRow
          label="Яркость"
          hint="Освещённость пещер и ночных сцен"
          value={value.gamma}
          min={0}
          max={1}
          step={0.05}
          displayValue={`${Math.round(value.gamma * 100)}%`}
          onChange={(v) => set("gamma", v)}
        />

        <RangeRow
          label="Эффект темноты"
          hint="Интенсивность пульсации темноты (Warden)"
          value={value.darknessEffectScale}
          min={0}
          max={1}
          step={0.05}
          displayValue={`${Math.round(value.darknessEffectScale * 100)}%`}
          onChange={(v) => set("darknessEffectScale", v)}
        />

        <SwitchRow
          label="Мягкое освещение"
          hint="Плавные тени в углах блоков (Smooth Lighting)"
          checked={value.ao}
          onChange={(v) => set("ao", v)}
        />

        <SwitchRow
          label="Полный экран"
          hint="Запускать игру в полноэкранном режиме"
          checked={value.fullscreen}
          onChange={(v) => set("fullscreen", v)}
        />

        <SwitchRow
          label="Вертикальная синхронизация (VSync)"
          hint="Убирает разрывы кадра по частоте монитора"
          checked={value.enableVsync}
          onChange={(v) => set("enableVsync", v)}
        />

        <SwitchRow
          label="Тени сущностей"
          hint="Круглые тени под игроками и мобами"
          checked={value.entityShadows}
          onChange={(v) => set("entityShadows", v)}
        />
      </div>

      <div className="setting-group">
        <div className="group-title">Звук</div>

        <RangeRow
          label="Общая громкость"
          hint="Главный уровень всех звуков"
          value={value.soundMaster}
          min={0}
          max={1}
          step={0.05}
          displayValue={`${Math.round(value.soundMaster * 100)}%`}
          onChange={(v) => set("soundMaster", v)}
        />

        <RangeRow
          label="Музыка"
          hint="Фоновый саундтрек Minecraft"
          value={value.soundMusic}
          min={0}
          max={1}
          step={0.05}
          displayValue={`${Math.round(value.soundMusic * 100)}%`}
          onChange={(v) => set("soundMusic", v)}
        />

        <RangeRow
          label="Враждебные мобы"
          hint="Звуки зомби, криперов и скелетов"
          value={value.soundHostile}
          min={0}
          max={1}
          step={0.05}
          displayValue={`${Math.round(value.soundHostile * 100)}%`}
          onChange={(v) => set("soundHostile", v)}
        />

        <RangeRow
          label="Игроки"
          hint="Шаги, удары и действия игроков"
          value={value.soundPlayers}
          min={0}
          max={1}
          step={0.05}
          displayValue={`${Math.round(value.soundPlayers * 100)}%`}
          onChange={(v) => set("soundPlayers", v)}
        />

        <RangeRow
          label="Погода"
          hint="Дождь и раскаты грома"
          value={value.soundWeather}
          min={0}
          max={1}
          step={0.05}
          displayValue={`${Math.round(value.soundWeather * 100)}%`}
          onChange={(v) => set("soundWeather", v)}
        />

        <RangeRow
          label="Блоки"
          hint="Звуки ломания и установки блоков"
          value={value.soundBlock}
          min={0}
          max={1}
          step={0.05}
          displayValue={`${Math.round(value.soundBlock * 100)}%`}
          onChange={(v) => set("soundBlock", v)}
        />

        <RangeRow
          label="Окружение"
          hint="Пещерные звуки и атмосфера"
          value={value.soundAmbient}
          min={0}
          max={1}
          step={0.05}
          displayValue={`${Math.round(value.soundAmbient * 100)}%`}
          onChange={(v) => set("soundAmbient", v)}
        />
      </div>

      <div className="setting-group">
        <div className="group-title">Управление и доступность</div>

        <RangeRow
          label="Чувствительность мыши"
          hint="Скорость поворота камеры в игре"
          value={value.mouseSensitivity}
          min={0}
          max={1}
          step={0.05}
          displayValue={`${Math.round(value.mouseSensitivity * 200)}%`}
          onChange={(v) => set("mouseSensitivity", v)}
        />

        <SwitchRow
          label="Прямой ввод мыши (Raw Input)"
          hint="Отключает ускорение мыши Windows в игре"
          checked={value.rawMouseInput}
          onChange={(v) => set("rawMouseInput", v)}
        />

        <SwitchRow
          label="Покачивание камеры"
          hint="Плавное покачивание рук при ходьбе"
          checked={value.bobView}
          onChange={(v) => set("bobView", v)}
        />

        <SwitchRow
          label="Автопрыжок"
          hint="Автоматически запрыгивать на блоки в 1 высоту"
          checked={value.autoJump}
          onChange={(v) => set("autoJump", v)}
        />

        <SwitchRow
          label="Субтитры"
          hint="Текстовые подсказки звуков в углу экрана"
          checked={value.showSubtitles}
          onChange={(v) => set("showSubtitles", v)}
        />
      </div>
    </div>
  );
}
