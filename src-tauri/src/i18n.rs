use std::sync::atomic::{AtomicBool, Ordering};

static IS_EN: AtomicBool = AtomicBool::new(false);

pub fn set_lang(lang: Option<&str>) {
    if let Some(l) = lang {
        let low = l.trim().to_ascii_lowercase();
        if low.starts_with("en") {
            IS_EN.store(true, Ordering::Relaxed);
            return;
        }
        if low.starts_with("ru") {
            IS_EN.store(false, Ordering::Relaxed);
            return;
        }
    }
    let sys_en = std::env::var("LANG")
        .or_else(|_| std::env::var("LC_ALL"))
        .map(|s| !s.to_ascii_lowercase().starts_with("ru"))
        .unwrap_or(false);
    IS_EN.store(sys_en, Ordering::Relaxed);
}

pub fn is_en() -> bool {
    IS_EN.load(Ordering::Relaxed)
}

pub fn tr<'a>(ru: &'a str, en: &'a str) -> &'a str {
    if is_en() {
        en
    } else {
        ru
    }
}

pub fn localize(input: &str) -> String {
    if !is_en() || input.is_ascii() {
        return input.to_string();
    }

    let mut s = input.to_string();
    // Exact and substring replacements ordered from longest/most specific to shortest
    const REPLACEMENTS: &[(&str, &str)] = &[
        // Launch & Discord
        ("Играет в ", "Playing "),
        ("В меню лаунчера", "In launcher menu"),
        ("Запуск сборки", "Launching instance"),
        ("Процесс завершился с кодом", "Process exited with code"),
        ("ВНИМАНИЕ: Для Minecraft", "WARNING: Minecraft"),
        ("требуется Java", "requires Java"),
        ("а используется Java", "but using Java"),
        ("Эта сборка уже запущена", "This instance is already running"),
        ("Сборка не запущена", "Instance is not running"),
        // Download & Mojang progress
        ("Подготовка файлов сборки...", "Preparing instance files..."),
        ("Проверка библиотек и ресурсов", "Checking libraries and assets"),
        ("Скачивание установщика", "Downloading installer"),
        ("Запуск установщика загрузчика...", "Running loader installer..."),
        ("Установка загрузчика", "Installing loader"),
        ("Загрузчик установлен.", "Loader installed."),
        ("Установщик загрузчика завершился с ошибкой", "Loader installer failed"),
        ("Загрузка клиента", "Downloading client"),
        ("Проверка клиента Minecraft", "Checking Minecraft client"),
        ("Клиент загружен.", "Client downloaded."),
        ("Ядро сервера готово к запуску.", "Server core is ready to start."),
        ("Скачивание установщика сервера...", "Downloading server installer..."),
        ("Загрузка библиотек", "Downloading libraries"),
        ("Загрузка ресурсов", "Downloading assets"),
        ("Установка Java", "Installing Java"),
        ("Скачивание Java", "Downloading Java"),
        ("Не удалось распаковать архив Java", "Failed to extract Java archive"),
        ("Не удалось установить Java", "Failed to install Java"),
        ("Не удалось загрузить ресурсы", "Failed to download assets"),
        ("Загрузка отменена", "Download cancelled"),
        ("Ошибка загрузки", "Download error"),
        ("Некорректная версия Minecraft", "Invalid Minecraft version"),
        ("Некорректная версия загрузчика", "Invalid loader version"),
        ("Не выбрана версия загрузчика", "No loader version selected"),
        ("Версия не найдена", "Version not found"),
        ("Готово к запуску", "Ready to launch"),
        ("Готово!", "Done!"),
        ("Готово.", "Done."),
        ("Установка отменена", "Installation cancelled"),
        ("Установка сборки отменена", "Modpack installation cancelled"),
        // Modpacks & Content
        ("Чтение архива CurseForge (.zip)...", "Reading CurseForge archive (.zip)..."),
        ("В архиве не найден manifest.json (это не модпак CurseForge)", "manifest.json not found in archive (not a CurseForge modpack)"),
        ("Распаковка overrides в", "Extracting overrides to"),
        ("Загрузка модов CurseForge", "Downloading CurseForge mods"),
        ("Получение информации о сборке на CurseForge...", "Fetching modpack info from CurseForge..."),
        ("Получение информации о сборке...", "Fetching modpack info..."),
        ("Скачивание архива", "Downloading archive"),
        ("Скачивание [", "Downloading ["),
        ("Пропущено [", "Skipped ["),
        ("шт.", "pcs"),
        ("полностью готова.", "is ready."),
        ("Сборка «", "Instance \""),
        ("» ", "\" "),
        ("Создание сборки", "Creating instance"),
        ("Распаковка конфигураций и файлов сборки (overrides)...", "Extracting configs and modpack files (overrides)..."),
        ("Не удалось получить файлы сборки на CurseForge", "Failed to fetch modpack files from CurseForge"),
        ("Не удалось получить файлы проекта на CurseForge", "Failed to fetch project files from CurseForge"),
        ("Не найден архив .zip для этой сборки на CurseForge", "No .zip archive found for this modpack on CurseForge"),
        ("Некорректный ID проекта CurseForge", "Invalid CurseForge project ID"),
        ("Некорректный ID сборки CurseForge", "Invalid CurseForge modpack ID"),
        ("На CurseForge нет совместимой версии для Minecraft", "No compatible version on CurseForge for Minecraft"),
        ("Некорректное имя файла", "Invalid filename"),
        ("Не удалось получить данные проекта на CurseForge", "Failed to fetch project data from CurseForge"),
        ("CurseForge вернул статус", "CurseForge returned status"),
        // Servers
        ("Создание сервера", "Creating server"),
        ("Подготовка ядра", "Preparing core"),
        ("Скачивание", "Downloading"),
        ("Установка Fabric Server", "Installing Fabric Server"),
        ("Установка Quilt Server", "Installing Quilt Server"),
        ("Установка Forge Server", "Installing Forge Server"),
        ("Установка NeoForge Server", "Installing NeoForge Server"),
        ("Установка завершена.", "Installation complete."),
        ("Установка сервера отменена", "Server installation cancelled"),
        ("Сервер запущен", "Server started"),
        ("Запуск сервера", "Starting server"),
        ("Сервер остановлен", "Server stopped"),
        ("Сервер уже запущен", "Server is already running"),
        ("Сервер не запущен", "Server is not running"),
        ("Сервер не найден", "Server not found"),
        ("порт", "port"),
        ("ОЗУ", "RAM"),
        ("МБ", "MB"),
        ("ГБ", "GB"),
        ("потоков", "threads"),
        ("контейнер: изолирован", "container: isolated"),
        ("ошибка установки ядра сервера", "server core installation error"),
        ("Ошибка установки ядра сервера", "Server core installation error"),
        ("не найден для версии Minecraft", "not found for Minecraft version"),
        ("Недостаточно свободной оперативной памяти", "Not enough free RAM"),
        ("Необходимо принять Minecraft EULA", "You must accept the Minecraft EULA"),
        ("Порт уже занят", "Port is already in use"),
        ("Встроенная графика", "Integrated graphics"),
        ("Консольный режим (nogui)", "Headless mode (nogui)"),
        ("Сервер с таким именем уже существует", "A server with this name already exists"),
        ("Сборка с таким именем уже существует", "An instance with this name already exists"),
        ("Некорректное имя", "Invalid name"),
        ("Бэкап создан", "Backup created"),
        ("Недостаточно места на диске", "Not enough free disk space"),
        // Auth & Accounts
        ("Получаем профиль Minecraft...", "Fetching Minecraft profile..."),
        ("Вход в Microsoft...", "Signing in with Microsoft..."),
        ("Авторизация Xbox Live...", "Authorizing with Xbox Live..."),
        ("Проверка лицензии Minecraft...", "Checking Minecraft license..."),
        ("Пустой токен Microsoft", "Empty Microsoft token"),
        ("Не удалось получить токен Microsoft", "Failed to obtain Microsoft token"),
        ("Не получен UHS от Xbox Live", "Did not receive UHS from Xbox Live"),
        ("Ошибка XSTS авторизации:", "XSTS authorization error:"),
        ("На этом аккаунте Microsoft не куплена лицензия Minecraft Java Edition", "This Microsoft account does not own Minecraft Java Edition"),
        ("Аккаунт не найден", "Account not found"),
        ("Смена скина доступна только для лицензионных аккаунтов Microsoft", "Skin upload is only available for licensed Microsoft accounts"),
        ("Требуется повторный вход в аккаунт Microsoft", "Please sign in to your Microsoft account again"),
        ("Сессия Microsoft истекла. Перезайдите в аккаунт Microsoft.", "Microsoft session expired. Please sign in to your Microsoft account again."),
        ("Файл скина должен быть PNG-изображением размером до 256 КБ", "Skin file must be a PNG image up to 256 KB"),
        ("Не удалось загрузить скин:", "Failed to upload skin:"),
        ("Не удалось получить список плащей", "Failed to fetch capes list"),
        ("Плащи доступны только для лицензионных аккаунтов Microsoft", "Capes are only available for licensed Microsoft accounts"),
        ("Не удалось изменить плащ", "Failed to change cape"),
        // lib.rs & tray & instances & worlds
        ("Вход в Microsoft - CubeX", "Microsoft Sign-In - CubeX"),
        ("Открыть CubeX", "Open CubeX"),
        ("Свернуть", "Minimize"),
        ("Выход", "Exit"),
        ("Вход отменён", "Sign-in cancelled"),
        ("Нельзя удалить запущенную сборку", "Cannot delete a running instance"),
        ("Нельзя удалить сборку во время загрузки", "Cannot delete an instance while downloading"),
        ("Подготовка сборки", "Preparing instance"),
        ("Все файлы загружены. Сборка готова к запуску.", "All files downloaded. Instance is ready to launch."),
        ("Проверка целостности файлов сборки...", "Verifying instance file integrity..."),
        ("Некорректное имя мира", "Invalid world name"),
        ("Мир не найден", "World not found"),
        // network.rs & firewall
        ("Основной порт сервера", "Main server port"),
        ("TCP блок:", "TCP blocked:"),
        ("TCP проброс:", "TCP forward:"),
        ("UDP блок:", "UDP blocked:"),
        ("Укажите корректный порт (1-65535)", "Enter a valid port (1-65535)"),
        ("Правило порта", "Port rule"),
        ("Укажите IP-адрес или префикс", "Enter an IP address or prefix"),
        // server_files.rs
        ("Недопустимый путь внутри папки сервера", "Invalid path inside server folder"),
        ("Папка не найдена", "Folder not found"),
        ("Файл не найден", "File not found"),
        ("Файл слишком большой для встроенного редактора (макс. 1 МБ)", "File is too large for the built-in editor (max 1 MB)"),
        ("Файл не является текстовым", "File is not a text file"),
        ("Нельзя удалить корневую папку сервера", "Cannot delete the server root folder"),
        ("Некорректный файл", "Invalid file"),
        // config.rs
        ("Некорректный формат изображения", "Invalid image format"),
        ("Поддерживаются только изображения PNG, JPG и WebP", "Only PNG, JPG, and WebP images are supported"),
        ("Не удалось декодировать изображение", "Failed to decode image"),
        ("Изображение слишком большое (макс. 5 МБ)", "Image is too large (max 5 MB)"),
        ("Базовые фоны нельзя удалить", "Built-in covers cannot be deleted"),
        ("Некорректное имя файла фона", "Invalid cover filename"),
        ("В архиве профиля не найден config.json", "config.json not found in profile archive"),
        // auth.rs / instances.rs / servers.rs remaining strings
        ("Никнейм должен содержать от 3 до 16 символов", "Username must be between 3 and 16 characters"),
        ("Никнейм может содержать только латинские буквы, цифры и _", "Username can only contain Latin letters, numbers, and _"),
        ("Не удалось получить список версий файла на Modrinth", "Failed to fetch file versions from Modrinth"),
        ("Сначала остановите сервер перед удалением", "Stop the server before deleting it"),
        ("Остановите сервер перед восстановлением бэкапа", "Stop the server before restoring a backup"),
        ("Остановите сервер перед сменой ядра", "Stop the server before changing the core"),
        ("Подпишите лицензионное соглашение EULA перед запуском сервера", "Accept the Minecraft EULA before starting the server"),
        ("Не найден запускаемый файл сервера (переустановите ядро)", "Server executable not found (reinstall the core)"),
        ("Vanilla-сервер не поддерживает моды и плагины", "Vanilla server does not support mods or plugins"),
        ("Лог для этой сборки пока пуст. Запустите сборку, чтобы увидеть журнал работы.", "The log for this instance is empty. Launch the instance to see its output."),
        // server_props.rs
        ("Сервер CubeX", "CubeX Server"),
        // Additional servers.rs / instances.rs / modrinth.rs errors & logs
        ("Укажите название сервера", "Enter a server name"),
        ("Укажите название сборки", "Enter an instance name"),
        ("Название сборки не может быть пустым", "Instance name cannot be empty"),
        ("Файл бэкапа не найден", "Backup file not found"),
        ("Скачивание server.jar...", "Downloading server.jar..."),
        ("Нет сборок", "No builds found for"),
        ("Не найдена ссылка на", "Download link not found for"),
        ("Не найден установщик Fabric", "Fabric installer not found"),
        ("Не найдена версия загрузчика для", "No loader version found for"),
        ("Некорректная версия", "Invalid version"),
        ("Некорректный ID", "Invalid ID"),
        ("Нет совместимой версии", "No compatible version available"),
        ("В архиве не найден modrinth.index.json", "modrinth.index.json not found in archive"),
        ("В .mrpack не указана версия Minecraft", "Minecraft version is missing in .mrpack"),
        ("Не удалось получить список версий сборки на Modrinth", "Failed to fetch modpack versions from Modrinth"),
        ("Нет доступных версий сборки", "No modpack versions available"),
        ("Файл сборки (.mrpack) не найден", "Modpack file (.mrpack) not found"),
        ("Некорректный ID сборки", "Invalid modpack ID"),
        ("Некорректное имя файла", "Invalid filename"),
        ("Ошибка загрузки клиента", "Failed to download client"),
        ("Подготовка файлов", "Preparing files"),
        ("Установка", "Installing"),
        // Generic leftovers
        ("Сборка", "Instance"),
        ("Сервер", "Server"),
        ("не найден", "not found"),
        ("не найдена", "not found"),
        ("Не удалось", "Failed to"),
        ("Ошибка", "Error"),
        ("«", "\""),
        ("»", "\""),
    ];

    for (ru, en) in REPLACEMENTS {
        if s.contains(ru) {
            s = s.replace(ru, en);
        }
    }
    s
}
