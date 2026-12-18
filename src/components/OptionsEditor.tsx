import type { GameOptions } from "../types";
import { useLang } from "../i18n";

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
  const { tr } = useLang();
  const set = <K extends keyof GameOptions>(key: K, val: GameOptions[K]) => {
    onChange({ ...value, [key]: val });
  };

  return (
    <div className="settings-groups">
      <div className="setting-group">
        <div className="group-title">{tr("Графика и экран (options.txt)", "Graphics and display (options.txt)")}</div>

        <div className="setting-row">
          <div className="setting-meta">
            <div className="setting-label">{tr("Язык игры", "Game language")}</div>
            <div className="setting-hint">{tr("Все доступные языки Minecraft", "All available Minecraft languages")}</div>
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
          label={tr("Качество графики", "Graphics quality")}
          hint={tr("Прозрачность листвы, тени и эффекты", "Leaf transparency, shadows, and effects")}
          value={value.graphicsMode}
          options={[
            { value: 0, label: tr("Быстрая", "Fast") },
            { value: 1, label: tr("Детальная", "Fancy") },
            { value: 2, label: "Fabulous" },
          ]}
          onChange={(v) => set("graphicsMode", v)}
        />

        <RangeRow
          label={tr("Дальность прорисовки", "Render distance")}
          hint={tr("Видимые чанки вокруг игрока", "Visible chunks around the player")}
          value={value.renderDistance}
          min={2}
          max={32}
          displayValue={tr(`${value.renderDistance} ч.`, `${value.renderDistance} ch.`)}
          onChange={(v) => set("renderDistance", v)}
        />

        <RangeRow
          label={tr("Дальность симуляции", "Simulation distance")}
          hint={tr("Радиус обновления мобов и механизмов", "Mob and redstone update radius")}
          value={value.simulationDistance}
          min={5}
          max={32}
          displayValue={tr(`${value.simulationDistance} ч.`, `${value.simulationDistance} ch.`)}
          onChange={(v) => set("simulationDistance", v)}
        />

        <RangeRow
          label={tr("Дальность сущностей", "Entity distance")}
          hint={tr("Расстояние видимости мобов и игроков", "Visibility distance for mobs and players")}
          value={value.entityDistanceScaling}
          min={0.5}
          max={5}
          step={0.25}
          displayValue={`${Math.round(value.entityDistanceScaling * 100)}%`}
          onChange={(v) => set("entityDistanceScaling", v)}
        />

        <RangeRow
          label={tr("Ограничение FPS", "Max framerate")}
          hint={tr("Максимум кадров в секунду (260 - без лимита)", "Maximum frames per second (260 = unlimited)")}
          value={value.maxFps}
          min={30}
          max={260}
          step={10}
          displayValue={value.maxFps >= 260 ? "∞" : `${value.maxFps}`}
          onChange={(v) => set("maxFps", v)}
        />

        <RangeRow
          label={tr("Поле зрения (FOV)", "Field of view (FOV)")}
          hint={tr("Угол обзора камеры в игре", "In-game camera field of view")}
          value={value.fov}
          min={-1}
          max={1}
          step={0.05}
          displayValue={`${Math.round(70 + value.fov * 40)}°`}
          onChange={(v) => set("fov", v)}
        />

        <SegmentedRow
          label={tr("Облака", "Clouds")}
          hint={tr("Стиль отрисовки облаков на небе", "Sky cloud rendering style")}
          value={value.renderClouds}
          options={[
            { value: "false", label: tr("Выкл", "Off") },
            { value: "fast", label: tr("Быстрые", "Fast") },
            { value: "true", label: tr("Объёмные", "Fancy") },
          ]}
          onChange={(v) => set("renderClouds", v)}
        />

        <SegmentedRow
          label={tr("Частицы", "Particles")}
          hint={tr("Количество частиц от факелов, зелий и взрывов", "Particles from torches, potions, and explosions")}
          value={value.particles}
          options={[
            { value: 0, label: tr("Все", "All") },
            { value: 1, label: tr("Меньше", "Decreased") },
            { value: 2, label: tr("Минимум", "Minimal") },
          ]}
          onChange={(v) => set("particles", v)}
        />

        <SegmentedRow
          label={tr("Масштаб интерфейса", "GUI scale")}
          hint={tr("Размер меню, хотбара и инвентаря", "Size of menus, hotbar, and inventory")}
          value={value.guiScale}
          options={[
            { value: 0, label: tr("Авто", "Auto") },
            { value: 1, label: "1" },
            { value: 2, label: "2" },
            { value: 3, label: "3" },
            { value: 4, label: "4" },
          ]}
          onChange={(v) => set("guiScale", v)}
        />

        <RangeRow
          label={tr("Уровни мипмаппинга", "Mipmap levels")}
          hint={tr("Сглаживание далёких текстур", "Smoothing of distant textures")}
          value={value.mipmapLevels}
          min={0}
          max={4}
          displayValue={`${value.mipmapLevels}`}
          onChange={(v) => set("mipmapLevels", v)}
        />

        <RangeRow
          label={tr("Сглаживание биомов", "Biome blend")}
          hint={tr("Плавность перехода цвета травы и воды", "Smoothness of grass and water color transitions")}
          value={value.biomeBlendRadius}
          min={0}
          max={7}
          displayValue={`${value.biomeBlendRadius * 2 + 1}×${value.biomeBlendRadius * 2 + 1}`}
          onChange={(v) => set("biomeBlendRadius", v)}
        />

        <RangeRow
          label={tr("Яркость", "Brightness")}
          hint={tr("Освещённость пещер и ночных сцен", "Cave and night scene illumination")}
          value={value.gamma}
          min={0}
          max={1}
          step={0.05}
          displayValue={`${Math.round(value.gamma * 100)}%`}
          onChange={(v) => set("gamma", v)}
        />

        <RangeRow
          label={tr("Эффект темноты", "Darkness effect")}
          hint={tr("Интенсивность пульсации темноты (Warden)", "Darkness pulsing intensity (Warden)")}
          value={value.darknessEffectScale}
          min={0}
          max={1}
          step={0.05}
          displayValue={`${Math.round(value.darknessEffectScale * 100)}%`}
          onChange={(v) => set("darknessEffectScale", v)}
        />

        <SwitchRow
          label={tr("Мягкое освещение", "Smooth lighting")}
          hint={tr("Плавные тени в углах блоков (Smooth Lighting)", "Smooth shadows in block corners")}
          checked={value.ao}
          onChange={(v) => set("ao", v)}
        />

        <SwitchRow
          label={tr("Полный экран", "Fullscreen")}
          hint={tr("Запускать игру в полноэкранном режиме", "Launch the game in fullscreen mode")}
          checked={value.fullscreen}
          onChange={(v) => set("fullscreen", v)}
        />

        <SwitchRow
          label={tr("Вертикальная синхронизация (VSync)", "VSync")}
          hint={tr("Убирает разрывы кадра по частоте монитора", "Prevents screen tearing by syncing to monitor refresh rate")}
          checked={value.enableVsync}
          onChange={(v) => set("enableVsync", v)}
        />

        <SwitchRow
          label={tr("Тени сущностей", "Entity shadows")}
          hint={tr("Круглые тени под игроками и мобами", "Circular shadows beneath players and mobs")}
          checked={value.entityShadows}
          onChange={(v) => set("entityShadows", v)}
        />
      </div>

      <div className="setting-group">
        <div className="group-title">{tr("Звук", "Audio")}</div>

        <RangeRow
          label={tr("Общая громкость", "Master volume")}
          hint={tr("Главный уровень всех звуков", "Overall level for all sounds")}
          value={value.soundMaster}
          min={0}
          max={1}
          step={0.05}
          displayValue={`${Math.round(value.soundMaster * 100)}%`}
          onChange={(v) => set("soundMaster", v)}
        />

        <RangeRow
          label={tr("Музыка", "Music")}
          hint={tr("Фоновый саундтрек Minecraft", "Minecraft background soundtrack")}
          value={value.soundMusic}
          min={0}
          max={1}
          step={0.05}
          displayValue={`${Math.round(value.soundMusic * 100)}%`}
          onChange={(v) => set("soundMusic", v)}
        />

        <RangeRow
          label={tr("Враждебные мобы", "Hostile creatures")}
          hint={tr("Звуки зомби, криперов и скелетов", "Sounds of zombies, creepers, and skeletons")}
          value={value.soundHostile}
          min={0}
          max={1}
          step={0.05}
          displayValue={`${Math.round(value.soundHostile * 100)}%`}
          onChange={(v) => set("soundHostile", v)}
        />

        <RangeRow
          label={tr("Игроки", "Players")}
          hint={tr("Шаги, удары и действия игроков", "Player footsteps, hits, and actions")}
          value={value.soundPlayers}
          min={0}
          max={1}
          step={0.05}
          displayValue={`${Math.round(value.soundPlayers * 100)}%`}
          onChange={(v) => set("soundPlayers", v)}
        />

        <RangeRow
          label={tr("Погода", "Weather")}
          hint={tr("Дождь и раскаты грома", "Rain and thunder")}
          value={value.soundWeather}
          min={0}
          max={1}
          step={0.05}
          displayValue={`${Math.round(value.soundWeather * 100)}%`}
          onChange={(v) => set("soundWeather", v)}
        />

        <RangeRow
          label={tr("Блоки", "Blocks")}
          hint={tr("Звуки ломания и установки блоков", "Block breaking and placing sounds")}
          value={value.soundBlock}
          min={0}
          max={1}
          step={0.05}
          displayValue={`${Math.round(value.soundBlock * 100)}%`}
          onChange={(v) => set("soundBlock", v)}
        />

        <RangeRow
          label={tr("Окружение", "Ambient / Environment")}
          hint={tr("Пещерные звуки и атмосфера", "Cave sounds and ambience")}
          value={value.soundAmbient}
          min={0}
          max={1}
          step={0.05}
          displayValue={`${Math.round(value.soundAmbient * 100)}%`}
          onChange={(v) => set("soundAmbient", v)}
        />
      </div>

      <div className="setting-group">
        <div className="group-title">{tr("Управление и доступность", "Controls and accessibility")}</div>

        <RangeRow
          label={tr("Чувствительность мыши", "Mouse sensitivity")}
          hint={tr("Скорость поворота камеры в игре", "In-game camera turn speed")}
          value={value.mouseSensitivity}
          min={0}
          max={1}
          step={0.05}
          displayValue={`${Math.round(value.mouseSensitivity * 200)}%`}
          onChange={(v) => set("mouseSensitivity", v)}
        />

        <SwitchRow
          label={tr("Прямой ввод мыши (Raw Input)", "Raw mouse input")}
          hint={tr("Отключает ускорение мыши Windows в игре", "Disables Windows mouse acceleration in-game")}
          checked={value.rawMouseInput}
          onChange={(v) => set("rawMouseInput", v)}
        />

        <SwitchRow
          label={tr("Покачивание камеры", "View bobbing")}
          hint={tr("Плавное покачивание рук при ходьбе", "Subtle hand bobbing while walking")}
          checked={value.bobView}
          onChange={(v) => set("bobView", v)}
        />

        <SwitchRow
          label={tr("Автопрыжок", "Auto-jump")}
          hint={tr("Автоматически запрыгивать на блоки в 1 высоту", "Automatically jump onto 1-block ledges")}
          checked={value.autoJump}
          onChange={(v) => set("autoJump", v)}
        />

        <SwitchRow
          label={tr("Субтитры", "Show subtitles")}
          hint={tr("Текстовые подсказки звуков в углу экрана", "Text captions for sounds in the corner of the screen")}
          checked={value.showSubtitles}
          onChange={(v) => set("showSubtitles", v)}
        />
      </div>
    </div>
  );
}
