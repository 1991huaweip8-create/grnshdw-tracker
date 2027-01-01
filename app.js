(function () {
            "use strict";

            const DEFAULT_SUPABASE_URL = "https://bwakvyrlwhixckboneoc.supabase.co";
            const DEFAULT_SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImJ3YWt2eXJsd2hpeGNrYm9uZW9jIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTczMDczMTYsImV4cCI6MjExMjg4MzMxNn0._JMUi79ABMGyDpi6WnbPD_XBkE3_P6wJUm9-bSw9bGo";
            const CFG_STORAGE_KEY = "dq_tracker_supabase_cfg_v1";
            const LOCAL_CACHE_KEY = "dq_tracker_cached_gamedata_v9";

            function getActiveSupabaseConfig() {
                try {
                    const saved = localStorage.getItem(CFG_STORAGE_KEY);
                    if (saved) {
                        const parsed = JSON.parse(saved);
                        if (parsed && parsed.url && parsed.key) {
                            return { url: parsed.url, key: parsed.key };
                        }
                    }
                } catch (e) {}
                return { url: DEFAULT_SUPABASE_URL, key: DEFAULT_SUPABASE_ANON_KEY };
            }

            let supabaseClient = null;
            let currentUser = null;
            let activeTab = "tasks";
            let taskCategoryFilter = "all";
            let albumFilter = "all";
            let albumSortAlmostDone = false;
            let selectedModalBadgeId = null;
            let currentAnchorIndex = 0;
            let selectedJournalTags = ["Alltagskomfort"];
            let selectedJournalMood = "😐";
            let isVaultOpen = false;
            let saveTimer = null;
            let randomMemoryPointer = 0;

            function byId(id) {
                return document.getElementById(id);
            }

            function getTodayIso() {
                const now = new Date();
                const y = now.getFullYear();
                const m = String(now.getMonth() + 1).padStart(2, "0");
                const d = String(now.getDate()).padStart(2, "0");
                return y + "-" + m + "-" + d;
            }

            function dateToIso(dt) {
                const y = dt.getFullYear();
                const m = String(dt.getMonth() + 1).padStart(2, "0");
                const d = String(dt.getDate()).padStart(2, "0");
                return y + "-" + m + "-" + d;
            }

            function getIsoWeekKey(isoDateStr) {
                const d = new Date((isoDateStr || getTodayIso()) + "T12:00:00");
                const dayNum = (d.getDay() + 6) % 7;
                d.setDate(d.getDate() - dayNum + 3);
                const firstThursday = new Date(d.getFullYear(), 0, 4);
                const firstDayNum = (firstThursday.getDay() + 6) % 7;
                firstThursday.setDate(firstThursday.getDate() - firstDayNum + 3);
                const weekNo = 1 + Math.round((d - firstThursday) / 604800000);
                return d.getFullYear() + "-W" + String(weekNo).padStart(2, "0");
            }

            function getCurrentWeekDays() {
                const now = new Date();
                const dayIdx = (now.getDay() + 6) % 7;
                const monday = new Date(now);
                monday.setDate(now.getDate() - dayIdx);
                const labels = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];
                const list = [];
                for (let i = 0; i < 7; i++) {
                    const dt = new Date(monday);
                    dt.setDate(monday.getDate() + i);
                    list.push({
                        label: labels[i],
                        iso: dateToIso(dt),
                        dayNum: dt.getDate()
                    });
                }
                return list;
            }

            function formatDeDate(isoStr) {
                if (!isoStr) return "";
                const parts = String(isoStr).split("-");
                if (parts.length === 3) {
                    return parts[2] + "." + parts[1] + "." + parts[0];
                }
                return isoStr;
            }

            function formatNumberDe(num, decimals) {
                const n = Number(num) || 0;
                return n.toLocaleString("de-DE", {
                    minimumFractionDigits: decimals || 0,
                    maximumFractionDigits: decimals || 0
                });
            }

            function calcStepXp(steps) {
                return Math.floor((Math.max(0, Number(steps) || 0)) / 500);
            }

            function showAuthMessages(errMsg, infoMsg) {
                const errBox = byId("authError");
                const infoBox = byId("authInfo");
                if (errBox) {
                    if (errMsg) {
                        errBox.textContent = errMsg;
                        errBox.classList.remove("hidden");
                    } else {
                        errBox.classList.add("hidden");
                        errBox.textContent = "";
                    }
                }
                if (infoBox) {
                    if (infoMsg) {
                        infoBox.textContent = infoMsg;
                        infoBox.classList.remove("hidden");
                    } else {
                        infoBox.classList.add("hidden");
                        infoBox.textContent = "";
                    }
                }
            }

            function escapeHtml(str) {
                return String(str === undefined || str === null ? "" : str)
                    .replace(/&/g, "&amp;")
                    .replace(/</g, "&lt;")
                    .replace(/>/g, "&gt;")
                    .replace(/"/g, "&quot;")
                    .replace(/'/g, "&#39;");
            }

            function showToast(message, type, undoCallback) {
                const container = byId("toastContainer");
                if (!container) return;
                const el = document.createElement("div");
                const styleClass = type === "error"
                    ? "bg-red-950/95 border-red-500/60 text-red-100"
                    : type === "info"
                        ? "bg-slate-900/95 border-blue-500/50 text-blue-100"
                        : "bg-slate-900/95 border-emerald-500/60 text-emerald-100";
                el.className = "pointer-events-auto px-4 py-2.5 rounded-2xl border shadow-xl text-xs font-semibold flex items-center justify-center gap-2.5 transition-all duration-300 " + styleClass;
                const msgSpan = document.createElement("span");
                msgSpan.textContent = message;
                el.appendChild(msgSpan);
                let removed = false;
                if (typeof undoCallback === "function") {
                    const undoBtn = document.createElement("button");
                    undoBtn.type = "button";
                    undoBtn.className = "px-2 py-0.5 rounded-lg bg-white/15 hover:bg-white/25 text-amber-200 font-extrabold text-[11px] shrink-0 cursor-pointer";
                    undoBtn.textContent = "Rückgängig";
                    undoBtn.addEventListener("click", function () {
                        if (removed) return;
                        removed = true;
                        if (el.parentNode) el.parentNode.removeChild(el);
                        undoCallback();
                    });
                    el.appendChild(undoBtn);
                }
                container.appendChild(el);
                const delay = typeof undoCallback === "function" ? 5000 : 2800;
                setTimeout(function () {
                    if (removed) return;
                    el.style.opacity = "0";
                    setTimeout(function () {
                        if (el.parentNode) el.parentNode.removeChild(el);
                    }, 300);
                }, delay);
            }

            function getLevelFromXp(totalXp) {
                const xp = Math.max(0, Number(totalXp) || 0);
                const maxLevel = 100;
                const xpPerLevel = 300;
                const rawLevel = Math.floor(xp / xpPerLevel) + 1;
                const level = Math.min(maxLevel, rawLevel);
                const currentLevelXp = level >= maxLevel ? xpPerLevel : (xp % xpPerLevel);
                const progressPercent = level >= maxLevel ? 100 : Math.min(100, Math.round((currentLevelXp / xpPerLevel) * 100));
                const overflowCount = level >= maxLevel ? Math.floor(Math.max(0, xp - (maxLevel - 1) * xpPerLevel) / xpPerLevel) : 0;
                const overflowXp = level >= maxLevel ? (xp % xpPerLevel) : currentLevelXp;
                return {
                    level: level,
                    currentLevelXp: level >= maxLevel ? overflowXp : currentLevelXp,
                    nextLevelXp: xpPerLevel,
                    progressPercent: level >= maxLevel ? Math.min(100, Math.round((overflowXp / xpPerLevel) * 100)) : progressPercent,
                    overflowCount: overflowCount
                };
            }

            const DEFAULT_ANCHORS = [
                "Fließendes, sauberes Trinkwasser direkt aus der Leitung ist für Milliarden Menschen nicht selbstverständlich.",
                "Ein ruhiges, warmes Zuhause und Noise-Cancelling-Ruhe am Abend sind echter Alltagsluxus.",
                "Gesunde Beine, die jeden Tag über 8.000 Schritte tragen können, sind keine Selbstverständlichkeit.",
                "Zeit mit der eigenen Familie und das Lachen der Tochter sind unbezahlbare Momente."
            ];
            const JOURNAL_TAGS = ["Alltagskomfort", "Familie", "Gesundheit", "Natur & Ruhe", "Fortschritt"];
            const JOURNAL_MOODS = ["😞", "😕", "😐", "🙂", "😄"];

            const DEFAULT_MEMORY_CATEGORIES = [
                { id: "mcat_quotes", label: "💬 Lustige Sprüche" },
                { id: "mcat_milestones", label: "🌟 Meilensteine" },
                { id: "mcat_adventures", label: "🥾 Ausflüge & Natur" }
            ];

            const DISTANCE_MILESTONES = [
                { id: "dist_01", km: 50, icon: "🥾", title: "Megamarsch-Distanz", desc: "50 km – Die legendäre Langstrecken-Wanderung an einem Stück." },
                { id: "dist_02", km: 100, icon: "🚴", title: "Elberadweg-Etappe", desc: "100 km – Von Dresden bis Dessau entlang der Elbe." },
                { id: "dist_03", km: 260, icon: "🌊", title: "Bodensee-Umrundung", desc: "260 km – Einmal komplett rund um das Schwäbische Meer." },
                { id: "dist_04", km: 500, icon: "🏔️", title: "Alpenüberquerung", desc: "500 km – Zu Fuß von Oberstdorf über die Alpen bis Meran." },
                { id: "dist_05", km: 800, icon: "🐚", title: "Jakobsweg (Camino Francés)", desc: "800 km – Von den Pyrenäen bis nach Santiago de Compostela." },
                { id: "dist_06", km: 1200, icon: "🏛️", title: "Gemmingen bis nach Rom", desc: "1.200 km – Über die Alpen bis in die Ewige Stadt." },
                { id: "dist_07", km: 1650, icon: "🏜️", title: "Durchquerung der Sahara (Nord-Süd)", desc: "1.650 km – Eine gewaltige Wüstenetappe zu Fuß." },
                { id: "dist_08", km: 2300, icon: "🐠", title: "Länge des Great Barrier Reefs", desc: "2.300 km – Das größte Korallenriff der Erde vor Australien." },
                { id: "dist_09", km: 3500, icon: "🛣️", title: "Route 66 (USA)", desc: "3.500 km – Von Chicago bis an die Pazifikküste in Santa Monica." },
                { id: "dist_10", km: 6300, icon: "🏯", title: "Chinesische Mauer (Hauptlinie)", desc: "6.300 km – Entlang des historischen Bauwerks durch Nordchina." },
                { id: "dist_11", km: 10000, icon: "🧭", title: "Viertel-Erdumrundung", desc: "10.000 km – Vom Nordpol bis zum Äquator." },
                { id: "dist_12", km: 40075, icon: "🌍", title: "Kompletter Erdumfang", desc: "40.075 km – Einmal komplett um den Äquator herum." }
            ];

            function getTotalStepsSum(d) {
                return (d.stepLogs || []).reduce(function (acc, l) { return acc + (Number(l.steps) || 0); }, 0);
            }
            function getTotalKmSum(d) {
                return (d.stepLogs || []).reduce(function (acc, l) { return acc + (Number(l.km) || 0); }, 0);
            }
            function getMaxDailySteps(d) {
                let m = 0;
                (d.stepLogs || []).forEach(function (l) { const s = Number(l.steps) || 0; if (s > m) m = s; });
                return m;
            }
            function getWalkingPadCount(d) {
                const ms = d.claimedStepMilestones || {};
                return Object.keys(ms).filter(function (k) { return (k.endsWith("_wp30") || k.endsWith("_wp60")) && ms[k]; }).length;
            }
            function getBossWinsCount(d) {
                const wb = d.weeklyBosses || {};
                return Object.keys(wb).filter(function (k) { return wb[k] && wb[k].claimed; }).length;
            }
            function getUniquePokemonCount(d) {
                const seen = {};
                (d.pokemonTrophies || []).forEach(function (t) { if (t && t.id) seen[t.id] = true; });
                return Object.keys(seen).length;
            }
            function getShinyPokemonCount(d) {
                return (d.pokemonTrophies || []).filter(function (t) { return t && t.shiny; }).length;
            }
            function getTcgCountByRarity(d, rarities) {
                return (d.tcgCards || []).filter(function (c) { return c && rarities.indexOf(c.rarity) >= 0; }).length;
            }
            function getMetCategoryCount(d) {
                const seen = {};
                (d.metCollection || []).forEach(function (a) { if (a && a.categoryKey) seen[a.categoryKey] = true; });
                return Object.keys(seen).length;
            }
            function getAmiiboSeriesCount(d) {
                const seen = {};
                (d.amiiboCollection || []).forEach(function (a) { if (a && a.amiiboSeries) seen[a.amiiboSeries] = true; });
                return Object.keys(seen).length;
            }

            const BADGE_CATEGORY_LABELS = {
                streak: "🔥 Ringe & Streak",
                steps: "👟 Schritte & Pad",
                dex: "📖 Pokédex",
                tcg: "🎴 TCG-Karten",
                met: "🏛️ Schatzkammer",
                amiibo: "🎮 Amiibo",
                mind: "🧠 Fokus & Familie",
                secret: "🕵️ Level & Geheim"
            };

            // 55 EINHEITLICHE SVG-ORDEN (ALLE APP-FUNKTIONEN)
            const BADGE_CATALOG = [
                // 1. Kontinuität & Ringe (8)
                { id: "m_streak_7", num: "01", cat: "streak", rarity: "bronze", svg: "flame", title: "Wochen-Funke", desc: "Halte eine Tages-Serie von 7 Tagen am Stück.", target: 7, current: function (d) { return Math.max(d.bestStreak || 0, d.streak || 0); } },
                { id: "m_streak_30", num: "02", cat: "streak", rarity: "silver", svg: "flame", title: "Monats-Flamme", desc: "Halte deine Routine-Serie volle 30 Tage lang.", target: 30, current: function (d) { return Math.max(d.bestStreak || 0, d.streak || 0); } },
                { id: "m_streak_90", num: "03", cat: "streak", rarity: "gold", svg: "flame", title: "Quartals-Hüter", desc: "90 Tage ununterbrochene Disziplin und Fokus.", target: 90, current: function (d) { return Math.max(d.bestStreak || 0, d.streak || 0); } },
                { id: "m_streak_180", num: "04", cat: "streak", rarity: "gold", svg: "shield", title: "Halbjahres-Titan", desc: "180 Tage Konstanz – ein halbes Jahr drangeblieben.", target: 180, current: function (d) { return Math.max(d.bestStreak || 0, d.streak || 0); } },
                { id: "m_streak_365", num: "05", cat: "streak", rarity: "diamond", svg: "crown", title: "Jahres-Legende", desc: "Ein komplettes Jahr (365 Tage) am Stück aktiv geblieben.", target: 365, current: function (d) { return Math.max(d.bestStreak || 0, d.streak || 0); } },
                { id: "m_ring_10", num: "06", cat: "streak", rarity: "bronze", svg: "rings", title: "Einklang-Starter", desc: "Schließe 10× alle 3 Tages-Ringe (Bewegung, Fokus, Dankbarkeit).", target: 10, current: function (d) { return d.tripleRingsCount || 0; } },
                { id: "m_ring_50", num: "07", cat: "streak", rarity: "silver", svg: "rings", title: "Perfekter Einklang", desc: "Schließe 50× alle 3 Aktivitäts-Ringe an einem Tag.", target: 50, current: function (d) { return d.tripleRingsCount || 0; } },
                { id: "m_ring_100", num: "08", cat: "streak", rarity: "gold", svg: "rings", title: "Triple-Großmeister", desc: "100 perfekte Tage mit allen 3 geschlossenen Ringen.", target: 100, current: function (d) { return d.tripleRingsCount || 0; } },

                // 2. Schritte, Distanz, Walking Pad & Bosse (13)
                { id: "m_steps_100k", num: "09", cat: "steps", rarity: "bronze", svg: "footsteps", title: "100k-Starter", desc: "Erreiche 100.000 Gesamt-Schritte.", target: 100000, current: getTotalStepsSum },
                { id: "m_steps_500k", num: "10", cat: "steps", rarity: "silver", svg: "footsteps", title: "500k-Wanderer", desc: "Erreiche 500.000 Gesamt-Schritte.", target: 500000, current: getTotalStepsSum },
                { id: "m_steps_1m", num: "11", cat: "steps", rarity: "gold", svg: "footsteps", title: "Schritte-Millionär", desc: "Knacke die 1.000.000 Gesamt-Schritte.", target: 1000000, current: getTotalStepsSum },
                { id: "m_steps_2m", num: "12", cat: "steps", rarity: "gold", svg: "mountain", title: "2-Millionen-Titan", desc: "Erreiche 2.000.000 Gesamt-Schritte.", target: 2000000, current: getTotalStepsSum },
                { id: "m_steps_4m", num: "13", cat: "steps", rarity: "diamond", svg: "globe", title: "Jahresziel (4 Mio.)", desc: "Erreiche dein komplettes Jahresziel von 4.000.000 Schritten.", target: 4000000, current: getTotalStepsSum },
                { id: "m_km_50", num: "14", cat: "steps", rarity: "bronze", svg: "compass", title: "Megamarsch-Distanz", desc: "Lege insgesamt 50 km zu Fuß zurück.", target: 50, current: function (d) { return Math.floor(getTotalKmSum(d)); } },
                { id: "m_km_260", num: "15", cat: "steps", rarity: "silver", svg: "compass", title: "Bodensee-Umrundung", desc: "Lege insgesamt 260 km zu Fuß zurück.", target: 260, current: function (d) { return Math.floor(getTotalKmSum(d)); } },
                { id: "m_km_1000", num: "16", cat: "steps", rarity: "gold", svg: "globe", title: "1.000-km-Pilger", desc: "Lege insgesamt 1.000 km zu Fuß zurück.", target: 1000, current: function (d) { return Math.floor(getTotalKmSum(d)); } },
                { id: "m_wp_5", num: "17", cat: "steps", rarity: "bronze", svg: "bolt", title: "Pad-Starter", desc: "Absolviere 5 Walking-Pad-Sessions (30/60 Min. Button).", target: 5, current: getWalkingPadCount },
                { id: "m_wp_30", num: "18", cat: "steps", rarity: "gold", svg: "bolt", title: "Pad-Dauerläufer", desc: "Absolviere 30 Walking-Pad-Sessions (30/60 Min. Button).", target: 30, current: getWalkingPadCount },
                { id: "m_boss_1", num: "19", cat: "steps", rarity: "bronze", svg: "sword", title: "Erster Boss-Sieg", desc: "Besiege deinen ersten Wochen-Boss (56.000 Schritte/Woche).", target: 1, current: getBossWinsCount },
                { id: "m_boss_4", num: "20", cat: "steps", rarity: "silver", svg: "sword", title: "Boss-Jäger", desc: "Besiege 4 Wochen-Bosse.", target: 4, current: getBossWinsCount },
                { id: "m_boss_12", num: "21", cat: "steps", rarity: "gold", svg: "sword", title: "Raid-Champion", desc: "Besiege 12 Wochen-Bosse.", target: 12, current: getBossWinsCount },

                // 3. Pokédex & Shinys (6)
                { id: "m_dex_25", num: "22", cat: "dex", rarity: "bronze", svg: "book", title: "Dex-Sammler", desc: "Fange 25 verschiedene Pokémon (Gen 1–3).", target: 25, current: getUniquePokemonCount },
                { id: "m_dex_100", num: "23", cat: "dex", rarity: "silver", svg: "book", title: "Dex-Kenner", desc: "Fange 100 verschiedene Pokémon (Gen 1–3).", target: 100, current: getUniquePokemonCount },
                { id: "m_dex_250", num: "24", cat: "dex", rarity: "gold", svg: "book", title: "Dex-Meister", desc: "Fange 250 verschiedene Pokémon (Gen 1–3).", target: 250, current: getUniquePokemonCount },
                { id: "m_dex_386", num: "25", cat: "dex", rarity: "diamond", svg: "crown", title: "Kompletter Dex", desc: "Vervollständige alle 386 Pokémon aus Gen 1–3.", target: 386, current: getUniquePokemonCount },
                { id: "m_shiny_1", num: "26", cat: "dex", rarity: "bronze", svg: "sparkle", title: "Erster Glitzer", desc: "Fange dein erstes schillerndes Pokémon (Shiny).", target: 1, current: getShinyPokemonCount },
                { id: "m_shiny_10", num: "27", cat: "dex", rarity: "gold", svg: "sparkle", title: "Shiny-Jäger", desc: "Fange insgesamt 10 schillernde Pokémon (Shinys).", target: 10, current: getShinyPokemonCount },

                // 4. TCG-Sammelkarten (7)
                { id: "m_tcg_1", num: "28", cat: "tcg", rarity: "bronze", svg: "card", title: "Erster Pull", desc: "Ziehe deine erste TCG-Karte aus einem Booster-Pack.", target: 1, current: function (d) { return (d.tcgCards || []).length; } },
                { id: "m_tcg_10", num: "29", cat: "tcg", rarity: "bronze", svg: "card", title: "Karten-Einsteiger", desc: "Sammle 10 verschiedene TCG-Karten im Album.", target: 10, current: function (d) { return (d.tcgCards || []).length; } },
                { id: "m_tcg_25", num: "30", cat: "tcg", rarity: "silver", svg: "card", title: "Karten-Sammler", desc: "Sammle 25 verschiedene TCG-Karten im Album.", target: 25, current: function (d) { return (d.tcgCards || []).length; } },
                { id: "m_tcg_75", num: "31", cat: "tcg", rarity: "gold", svg: "card", title: "Binder-Architekt", desc: "Sammle 75 verschiedene TCG-Karten im Album.", target: 75, current: function (d) { return (d.tcgCards || []).length; } },
                { id: "m_tcg_150", num: "32", cat: "tcg", rarity: "diamond", svg: "crown", title: "TCG-Legende", desc: "Sammle 150 verschiedene TCG-Karten im Album.", target: 150, current: function (d) { return (d.tcgCards || []).length; } },
                { id: "m_tcg_sir_5", num: "33", cat: "tcg", rarity: "silver", svg: "star", title: "SIR-Jäger", desc: "Ziehe 5 Special Illustration Rares.", target: 5, current: function (d) { return getTcgCountByRarity(d, ["Special Illustration Rare"]); } },
                { id: "m_tcg_gal_10", num: "34", cat: "tcg", rarity: "gold", svg: "gem", title: "Galerie-Kurator", desc: "Sammle 10 Trainer- oder Galarian-Gallery-Karten.", target: 10, current: function (d) { return getTcgCountByRarity(d, ["Trainer Gallery", "Galarian Gallery"]); } },

                // 5. Schatzkammer (11 Ordner) (5)
                { id: "m_met_1", num: "35", cat: "met", rarity: "bronze", svg: "compass", title: "Erster Fund", desc: "Entdecke deine erste Karte in der Schatzkammer.", target: 1, current: function (d) { return (d.metCollection || []).length; } },
                { id: "m_met_5", num: "36", cat: "met", rarity: "bronze", svg: "compass", title: "Schatz-Einsteiger", desc: "Sammle 10 verschiedene Karten in der Schatzkammer.", target: 10, current: function (d) { return (d.metCollection || []).length; } },
                { id: "m_met_15", num: "37", cat: "met", rarity: "silver", svg: "gem", title: "Sammler-Vitrine", desc: "Sammle 30 verschiedene Karten in der Schatzkammer.", target: 30, current: function (d) { return (d.metCollection || []).length; } },
                { id: "m_met_40", num: "38", cat: "met", rarity: "gold", svg: "trophy", title: "Archiv-Meister", desc: "Sammle 100 verschiedene Karten in deiner Schatzkammer.", target: 100, current: function (d) { return (d.metCollection || []).length; } },
                { id: "m_met_cat_4", num: "39", cat: "met", rarity: "silver", svg: "globe", title: "Universal-Sammler", desc: "Sammle Karten aus allen 11 Schatzkammer-Ordnern.", target: 11, current: getMetCategoryCount },

                // 6. Fokus, Journal & Tochter (6)
                { id: "m_jrn_30", num: "40", cat: "mind", rarity: "bronze", svg: "sun", title: "Dankbarkeits-Keim", desc: "Speichere 30 Einträge im Dankbarkeits-Journal.", target: 30, current: function (d) { return (d.journalEntries || []).length; } },
                { id: "m_jrn_100", num: "41", cat: "mind", rarity: "silver", svg: "sun", title: "Perspektiv-Kompass", desc: "100 bewusst festgehaltene Dankbarkeits-Momente.", target: 100, current: function (d) { return (d.journalEntries || []).length; } },
                { id: "m_jrn_365", num: "42", cat: "mind", rarity: "diamond", svg: "sun", title: "Chronist der Fülle", desc: "365 Einträge im Dankbarkeits-Journal.", target: 365, current: function (d) { return (d.journalEntries || []).length; } },
                { id: "m_vlt_25", num: "43", cat: "mind", rarity: "bronze", svg: "lock", title: "Kopf-Frei-Starter", desc: "Schließe 25 Grübel-Gedanken sicher im Tresor weg.", target: 25, current: function (d) { return d.totalVaultCount || (d.vaultItems || []).length; } },
                { id: "m_vlt_100", num: "44", cat: "mind", rarity: "gold", svg: "lock", title: "Stoischer Meister", desc: "100 Gedanken im Grübel-Tresor abgelegt.", target: 100, current: function (d) { return d.totalVaultCount || (d.vaultItems || []).length; } },
                { id: "m_mem_25", num: "45", cat: "mind", rarity: "gold", svg: "heart", title: "Familien-Chronist", desc: "Halte 25 schöne Tochter-Momente fest.", target: 25, current: function (d) { return (d.daughterMemories || []).length; } },

                // 7. Level & Geheim-Erfolge (5)
                { id: "m_lvl_25", num: "46", cat: "secret", rarity: "silver", svg: "star", title: "Level 25", desc: "Erreiche Level 25 (7.200 XP).", target: 25, current: function (d) { return getLevelFromXp(d.xp || 0).level; } },
                { id: "m_lvl_50", num: "47", cat: "secret", rarity: "gold", svg: "star", title: "Level 50", desc: "Erreiche Level 50 (14.700 XP).", target: 50, current: function (d) { return getLevelFromXp(d.xp || 0).level; } },
                { id: "m_lvl_100", num: "48", cat: "secret", rarity: "diamond", svg: "crown", title: "Level 100", desc: "Erreiche das maximale Level 100 (29.700 XP).", target: 100, current: function (d) { return getLevelFromXp(d.xp || 0).level; } },
                { id: "m_sec_owl", num: "49", cat: "secret", secret: true, rarity: "silver", svg: "moon", title: "Nacht-Wanderer", desc: "Geheim-Erfolg: Trage nach 22:00 Uhr noch Schritte ein.", target: 1, current: function (d) { return (d.secretFlags && d.secretFlags.nightOwl) ? 1 : 0; } },
                { id: "m_sec_20k", num: "50", cat: "secret", secret: true, rarity: "gold", svg: "mountain", title: "20k-Endurance-Tag", desc: "Geheim-Erfolg: Erreiche 20.000+ Schritte an einem einzigen Tag.", target: 20000, current: getMaxDailySteps },

                // 8. Amiibo-Regal (5)
                { id: "m_amiibo_1", num: "51", cat: "amiibo", rarity: "bronze", svg: "cube", title: "Erste Figur", desc: "Ziehe deine erste Amiibo-Figur ins Regal.", target: 1, current: function (d) { return (d.amiiboCollection || []).length; } },
                { id: "m_amiibo_5", num: "52", cat: "amiibo", rarity: "bronze", svg: "cube", title: "Regal-Starter", desc: "Sammle 5 verschiedene Amiibo-Figuren.", target: 5, current: function (d) { return (d.amiiboCollection || []).length; } },
                { id: "m_amiibo_15", num: "53", cat: "amiibo", rarity: "silver", svg: "cube", title: "Vitrine-Sammler", desc: "Sammle 15 verschiedene Amiibo-Figuren.", target: 15, current: function (d) { return (d.amiiboCollection || []).length; } },
                { id: "m_amiibo_35", num: "54", cat: "amiibo", rarity: "gold", svg: "trophy", title: "Regal-Meister", desc: "Sammle 35 verschiedene Amiibo-Figuren.", target: 35, current: function (d) { return (d.amiiboCollection || []).length; } },
                { id: "m_amiibo_ser_3", num: "55", cat: "amiibo", rarity: "silver", svg: "star", title: "Serien-Kenner", desc: "Sammle Amiibo-Figuren aus 3 verschiedenen Serien.", target: 3, current: getAmiiboSeriesCount }
            ];

            const RARITY_STYLES = {
                bronze: {
                    label: "🥉 Bronze",
                    border: "border-amber-600/80 shadow-amber-900/25",
                    badgeBg: "bg-amber-900/50 text-amber-200 border border-amber-600/70",
                    glow: "from-amber-700/30 via-slate-900 to-slate-950"
                },
                silver: {
                    label: "🥈 Silber",
                    border: "border-slate-300/80 shadow-slate-400/20",
                    badgeBg: "bg-slate-700/60 text-slate-100 border border-slate-300/60",
                    glow: "from-slate-400/25 via-slate-900 to-slate-950"
                },
                gold: {
                    label: "🥇 Gold",
                    border: "border-amber-400/90 shadow-amber-500/30",
                    badgeBg: "bg-amber-500/25 text-amber-200 border border-amber-400/70",
                    glow: "from-amber-400/30 via-slate-900 to-slate-950"
                },
                diamond: {
                    label: "💎 Diamant",
                    border: "border-cyan-400 shadow-cyan-400/35",
                    badgeBg: "bg-cyan-500/25 text-cyan-100 border border-cyan-400/70",
                    glow: "from-cyan-400/30 via-indigo-950/60 to-slate-950"
                }
            };

            function defaultGameData() {
                const today = getTodayIso();
                return {
                totalElevationHm: 0,
                wpMuseumCollection: [],
                unopenedWpMuseumPacks: 0,
                    duplicateDust: 0,
                    pinnedCompanions: [],
                    xp: 0,
                    gold: 0,
                    streak: 0,
                    bestStreak: 0,
                    lastActiveDate: today,
                    shieldWeekKey: getIsoWeekKey(today),
                    shieldAvailable: true,
                    shieldUsedDates: [],
                    weeklyChestsOpened: 0,
                    claimedWeeklyChests: {},
                    secretFlags: { nightOwl: false, earlyBird: false },
                    totalQuestsCompleted: 0,
                    totalMovementCompleted: 0,
                    tripleRingsCount: 0,
                    tripleRingClaimedToday: false,
                    vaultUsesToday: 0,
                    totalVaultCount: 0,
                    memoryUsesToday: 0,
                    journalStreak: 0,
                    lastJournalDate: null,
                    unlockedBadgeDates: {},
                    customBadgeImages: {},
                    unopenedBoosters: 1,
                    lastTrackedLevel: 1,
                    lastOverflowCount: 0,
                    tcgCards: [],
                    metCollection: [],
                    unopenedMetPacks: 1,
                    amiiboCollection: [],
                    unopenedAmiiboPacks: 0,
                    boosterStepMilestoneTracker: 0,
                    pokemonTrophies: [],
                    eggStepsProgress: 0,
                    claimedStepMilestones: {},
                    weeklyBosses: {},
                    stepLogs: [],
                    quests: [
                        { id: "q_brush_morning", title: "Zähne putzen (Morgen)", category: "hygiene", timeOfDay: "morning", intervalDays: 1, lastCompletedDate: null, xp: 20, completed: false },
                        { id: "q_shave", title: "Rasieren / Bartpflege", category: "hygiene", timeOfDay: "morning", intervalDays: 2, lastCompletedDate: null, xp: 30, completed: false },
                        { id: "q_steps", title: "Tagesziel Schritte (8.000+) erreicht", category: "movement", timeOfDay: "day", intervalDays: 1, lastCompletedDate: null, xp: 50, completed: false },
                        { id: "q_walk", title: "Walking Pad (9° Steigung) / Abendrunde", category: "movement", timeOfDay: "day", intervalDays: 1, lastCompletedDate: null, xp: 40, completed: false },
                        { id: "q_focus", title: "Noise-Cancelling Fokus-Block (ohne News/Grübeln)", category: "focus", timeOfDay: "day", intervalDays: 1, lastCompletedDate: null, xp: 40, completed: false },
                        { id: "q_gratitude", title: "Bewusster Dankbarkeits-Moment", category: "gratitude", timeOfDay: "evening", intervalDays: 1, lastCompletedDate: null, xp: 30, completed: false },
                        { id: "q_brush_evening", title: "Zähne putzen (Abend)", category: "hygiene", timeOfDay: "evening", intervalDays: 1, lastCompletedDate: null, xp: 20, completed: false }
                    ],
                    journalEntries: [],
                    perspectiveAnchors: DEFAULT_ANCHORS.slice(),
                    memoryCategories: DEFAULT_MEMORY_CATEGORIES.map(function (c) { return Object.assign({}, c); }),
                    daughterMemories: [],
                    vaultItems: [],
                    dailyHistory: {
                        [today]: 0
                    }
                };
            }

            let gameData = defaultGameData();
            window.gameData = gameData;

            function migrateGameData(raw) {
                const base = defaultGameData();
                if (!raw || typeof raw !== "object") return base;

                const rawQuests = Array.isArray(raw.quests) && raw.quests.length > 0 ? raw.quests : base.quests;
                const migratedQuests = rawQuests.map(function (q) {
                    const cat = q.category || "movement";
                    const defaultTod = cat === "hygiene" ? "morning" : (cat === "gratitude" ? "evening" : "day");
                    return {
                        id: q.id || ("q_" + Math.random().toString(36).slice(2, 8)),
                        title: q.title || "Aufgabe",
                        category: cat,
                        timeOfDay: q.timeOfDay || defaultTod,
                        intervalDays: Math.max(1, Number(q.intervalDays) || 1),
                        lastCompletedDate: q.lastCompletedDate || (q.completed ? (raw.lastActiveDate || getTodayIso()) : null),
                        xp: Number(q.xp) || 25,
                        completed: Boolean(q.completed)
                    };
                });

                const migratedStepLogs = Array.isArray(raw.stepLogs)
                    ? raw.stepLogs.filter(function (s) { return s && s.date; }).map(function (s) {
                        const steps = Math.max(0, Math.round(Number(s.steps) || 0));
                        const km = s.km !== undefined && s.km !== null && Number(s.km) > 0
                            ? Math.round(Number(s.km) * 100) / 100
                            : Math.round((steps * 0.00078) * 100) / 100;
                        return { date: String(s.date), steps: steps, km: km };
                    })
                    : [];

                const currentWk = getIsoWeekKey(getTodayIso());

                return {
                    totalElevationHm: Math.max(0, Math.round(Number(raw.totalElevationHm) || 0)),
                    wpMuseumCollection: Array.isArray(raw.wpMuseumCollection) ? raw.wpMuseumCollection : [],
                    unopenedWpMuseumPacks: Math.max(0, Number(raw.unopenedWpMuseumPacks) || 0),
                    duplicateDust: Math.max(0, Number(raw.duplicateDust) || 0),
                    pinnedCompanions: Array.isArray(raw.pinnedCompanions) ? raw.pinnedCompanions.slice(0, 3) : [],
                    xp: Number(raw.xp) || 0,
                    gold: Number(raw.gold) || 0,
                    streak: Number(raw.streak) || 0,
                    bestStreak: Number(raw.bestStreak) || 0,
                    lastActiveDate: raw.lastActiveDate || base.lastActiveDate,
                    shieldWeekKey: raw.shieldWeekKey || currentWk,
                    shieldAvailable: raw.shieldWeekKey === currentWk ? (raw.shieldAvailable !== false) : true,
                    shieldUsedDates: Array.isArray(raw.shieldUsedDates) ? raw.shieldUsedDates : [],
                    weeklyChestsOpened: Number(raw.weeklyChestsOpened) || 0,
                    claimedWeeklyChests: (raw.claimedWeeklyChests && typeof raw.claimedWeeklyChests === "object") ? raw.claimedWeeklyChests : {},
                    secretFlags: (raw.secretFlags && typeof raw.secretFlags === "object") ? raw.secretFlags : { nightOwl: false, earlyBird: false },
                    totalQuestsCompleted: Number(raw.totalQuestsCompleted) || 0,
                    totalMovementCompleted: Number(raw.totalMovementCompleted) || 0,
                    tripleRingsCount: Number(raw.tripleRingsCount) || 0,
                    tripleRingClaimedToday: Boolean(raw.tripleRingClaimedToday),
                    vaultUsesToday: Number(raw.vaultUsesToday) || 0,
                    totalVaultCount: Number(raw.totalVaultCount) || (Array.isArray(raw.vaultItems) ? raw.vaultItems.length : 0),
                    memoryUsesToday: Number(raw.memoryUsesToday) || 0,
                    journalStreak: Number(raw.journalStreak) || 0,
                    lastJournalDate: raw.lastJournalDate || null,
                    unlockedBadgeDates: (raw.unlockedBadgeDates && typeof raw.unlockedBadgeDates === "object") ? raw.unlockedBadgeDates : {},
                    customBadgeImages: (raw.customBadgeImages && typeof raw.customBadgeImages === "object") ? raw.customBadgeImages : {},
                    unopenedBoosters: raw.unopenedBoosters !== undefined ? Math.max(0, Number(raw.unopenedBoosters) || 0) : 1,
                    lastTrackedLevel: Math.max(1, Number(raw.lastTrackedLevel) || getLevelFromXp(raw.xp || 0).level),
                    lastOverflowCount: Math.max(0, Number(raw.lastOverflowCount) || 0),
                    tcgCards: Array.isArray(raw.tcgCards) ? raw.tcgCards : [],
                    metCollection: !raw.metReset3_v1
                        ? []
                        : (Array.isArray(raw.metCollection)
                            ? raw.metCollection.filter(function (item) {
                                if (!item) return false;
                                const url = String(item.objectURL || item.image || item.imageLarge || "");
                                return url.indexOf("metmuseum.org") < 0;
                            })
                            : []),
                    metReset3_v1: true,
                    unopenedMetPacks: (raw.unopenedMetPacks !== undefined ? Math.max(0, Number(raw.unopenedMetPacks) || 0) : 0) + (!raw.metTestPackGranted_v2 ? 1 : 0) + (!raw.metReset3_v1 ? 1 : 0),
                    metTestPackGranted_v2: true,
                    amiiboCollection: Array.isArray(raw.amiiboCollection) ? raw.amiiboCollection : [],
                    unopenedAmiiboPacks: Math.max(0, Number(raw.unopenedAmiiboPacks) || 0),
                    boosterStepMilestoneTracker: Math.max(0, Number(raw.boosterStepMilestoneTracker) || 0),
                    pokemonTrophies: Array.isArray(raw.pokemonTrophies) ? raw.pokemonTrophies : [],
                    eggStepsProgress: Number(raw.eggStepsProgress) || 0,
                    claimedStepMilestones: (raw.claimedStepMilestones && typeof raw.claimedStepMilestones === "object") ? raw.claimedStepMilestones : {},
                    weeklyBosses: (raw.weeklyBosses && typeof raw.weeklyBosses === "object") ? raw.weeklyBosses : {},
                    stepLogs: migratedStepLogs,
                    quests: migratedQuests,
                    journalEntries: Array.isArray(raw.journalEntries) ? raw.journalEntries : [],
                    perspectiveAnchors: Array.isArray(raw.perspectiveAnchors) && raw.perspectiveAnchors.length > 0 ? raw.perspectiveAnchors : base.perspectiveAnchors,
                    memoryCategories: Array.isArray(raw.memoryCategories) && raw.memoryCategories.length > 0 ? raw.memoryCategories : base.memoryCategories,
                    daughterMemories: Array.isArray(raw.daughterMemories) ? raw.daughterMemories : [],
                    vaultItems: Array.isArray(raw.vaultItems) ? raw.vaultItems : [],
                    dailyHistory: (raw.dailyHistory && typeof raw.dailyHistory === "object") ? raw.dailyHistory : base.dailyHistory
                };
            }

            function daysBetweenIso(d1, d2) {
                if (!d1 || !d2) return 999;
                const a = new Date(d1 + "T00:00:00");
                const b = new Date(d2 + "T00:00:00");
                return Math.round((b - a) / 86400000);
            }

            function markTodayActiveInHistory() {
                const today = getTodayIso();
                if (!gameData.dailyHistory || typeof gameData.dailyHistory !== "object") {
                    gameData.dailyHistory = {};
                }
                gameData.dailyHistory[today] = (Number(gameData.dailyHistory[today]) || 0) + 1;
            }

            function computeCurrentStreak() {
                const activeSet = new Set();
                (gameData.stepLogs || []).forEach(function (s) {
                    if (s && s.date && (Number(s.steps) || 0) > 0) activeSet.add(String(s.date));
                });
                if (gameData.dailyHistory && typeof gameData.dailyHistory === "object") {
                    Object.keys(gameData.dailyHistory).forEach(function (dt) {
                        if ((Number(gameData.dailyHistory[dt]) || 0) > 0) activeSet.add(String(dt));
                    });
                }
                (gameData.journalEntries || []).forEach(function (j) {
                    if (j && j.date) activeSet.add(String(j.date));
                });
                const shieldedSet = new Set(Array.isArray(gameData.shieldUsedDates) ? gameData.shieldUsedDates : []);

                const today = getTodayIso();
                const cursor = new Date(today + "T12:00:00");
                let count = 0;

                // If today is not yet active, allow streak to continue from yesterday
                if (!activeSet.has(today)) {
                    cursor.setDate(cursor.getDate() - 1);
                }

                for (let i = 0; i < 400; i++) {
                    const iso = dateToIso(cursor);
                    if (activeSet.has(iso) || shieldedSet.has(iso)) {
                        if (activeSet.has(iso)) count += 1;
                        cursor.setDate(cursor.getDate() - 1);
                    } else {
                        break;
                    }
                }
                return count;
            }

            function computeWalkingPadStreak() {
                const ms = gameData.claimedStepMilestones || {};
                const wpDates = new Set();
                Object.keys(ms).forEach(function (k) {
                    if (!ms[k]) return;
                    if (k.endsWith("_wp30") || k.endsWith("_wp60") || k.endsWith("_wp7")) {
                        wpDates.add(k.slice(0, 10)); // YYYY-MM-DD
                    }
                });

                const today = getTodayIso();
                const cursor = new Date(today + "T12:00:00");
                let count = 0;

                // Erlaubt, dass der Streak auch dann steht, wenn heute noch keine Session war
                if (!wpDates.has(today)) {
                    cursor.setDate(cursor.getDate() - 1);
                }

                for (let i = 0; i < 400; i++) {
                    const iso = dateToIso(cursor);
                    if (wpDates.has(iso)) {
                        count += 1;
                        cursor.setDate(cursor.getDate() - 1);
                    } else {
                        break;
                    }
                }
                return count;
            }

            function syncStreakFromData() {
                const calc = computeCurrentStreak();
                gameData.streak = calc;
                gameData.bestStreak = Math.max(Number(gameData.bestStreak) || 0, calc);
            }

            function performDailyRollover() {
                const today = getTodayIso();
                const currentWk = getIsoWeekKey(today);

                if (gameData.shieldWeekKey !== currentWk) {
                    gameData.shieldWeekKey = currentWk;
                    gameData.shieldAvailable = true;
                }

                const last = gameData.lastActiveDate || today;
                if (last !== today) {
                    const diff = daysBetweenIso(last, today);
                    if (diff === 2 && gameData.streak > 0 && gameData.shieldAvailable) {
                        gameData.shieldAvailable = false;
                        const missedDate = new Date(today + "T12:00:00");
                        missedDate.setDate(missedDate.getDate() - 1);
                        const missedIso = dateToIso(missedDate);
                        if (!Array.isArray(gameData.shieldUsedDates)) gameData.shieldUsedDates = [];
                        if (gameData.shieldUsedDates.indexOf(missedIso) < 0) {
                            gameData.shieldUsedDates.push(missedIso);
                        }
                        setTimeout(function () {
                            showToast("🛡️ Streak-Schild hat deine " + gameData.streak + "-Tage-Serie gerettet!", "info");
                        }, 600);
                    } else if (diff > 1) {
                        gameData.streak = 0;
                    }

                    gameData.tripleRingClaimedToday = false;
                    gameData.vaultUsesToday = 0;
                    gameData.memoryUsesToday = 0;
                    gameData.lastActiveDate = today;

                    gameData.quests.forEach(function (q) {
                        if (!q.lastCompletedDate) {
                            q.completed = false;
                        } else {
                            const since = daysBetweenIso(q.lastCompletedDate, today);
                            q.completed = since < (q.intervalDays || 1);
                        }
                    });
                }
                syncStreakFromData();
                checkAndUnlockBadges();
            }

            function checkAndUnlockBadges() {
                const today = getTodayIso();
                if (!gameData.unlockedBadgeDates) gameData.unlockedBadgeDates = {};
                BADGE_CATALOG.forEach(function (b) {
                    if (!gameData.unlockedBadgeDates[b.id] && b.current(gameData) >= b.target) {
                        gameData.unlockedBadgeDates[b.id] = today;
                        showToast("🏆 Erfolg freigeschaltet: " + b.title + "!", "success");
                    }
                });
            }

            function saveLocalCache() {
                try {
                    localStorage.setItem(LOCAL_CACHE_KEY, JSON.stringify(gameData));
                } catch (e) {}
            }

            function scheduleCloudSave() {
                saveLocalCache();
                if (saveTimer) clearTimeout(saveTimer);
                saveTimer = setTimeout(function () {
                    persistToSupabaseNow();
                }, 900);
            }

            async function persistToSupabaseNow() {
                saveLocalCache();
                if (!supabaseClient || !currentUser) return;
                try {
                    const payload = {
                        user_id: currentUser.id,
                        game_data: gameData,
                        updated_at: new Date().toISOString()
                    };
                    const res = await supabaseClient.from("user_progress").upsert(payload, { onConflict: "user_id" });
                    if (!res.error && byId("lastSyncTimestamp")) {
                        byId("lastSyncTimestamp").textContent = "Zuletzt gespeichert: " + new Date().toLocaleTimeString("de-DE");
                    }
                } catch (err) {}
            }

            function initSupabaseClient() {
                if (!window.supabase || !window.supabase.createClient) return false;
                const cfg = getActiveSupabaseConfig();
                supabaseClient = window.supabase.createClient(cfg.url, cfg.key);
                if (byId("cfgSupabaseUrl")) byId("cfgSupabaseUrl").value = cfg.url;
                if (byId("cfgSupabaseKey")) byId("cfgSupabaseKey").value = cfg.key;
                return true;
            }

            async function startAuthenticatedSession(user) {
                currentUser = user;
                byId("authScreen").classList.add("hidden");
                byId("appContainer").classList.remove("hidden");

                try {
                    const cached = localStorage.getItem(LOCAL_CACHE_KEY);
                    if (cached) {
                        gameData = migrateGameData(JSON.parse(cached));
                        window.gameData = gameData;
                    }
                } catch (e) {}

                if (supabaseClient && currentUser) {
                    try {
                        const res = await supabaseClient
                            .from("user_progress")
                            .select("game_data")
                            .eq("user_id", currentUser.id)
                            .maybeSingle();

                        if (res.data && res.data.game_data) {
                            const hadMetArtifacts = Array.isArray(res.data.game_data.metCollection) && res.data.game_data.metCollection.some(function (item) {
                                if (!item) return false;
                                const url = String(item.objectURL || item.image || item.imageLarge || "");
                                return url.indexOf("metmuseum.org") >= 0;
                            });
                            const needsMetResetSave = !res.data.game_data.metReset3_v1;
                            gameData = migrateGameData(res.data.game_data);
                        window.gameData = gameData;
                            if (hadMetArtifacts || needsMetResetSave) {
                                await persistToSupabaseNow();
                            }
                        } else {
                            await persistToSupabaseNow();
                        }
                    } catch (err) {}
                }

                performDailyRollover();
                if (byId("stepsDateInput") && !byId("stepsDateInput").value) {
                    byId("stepsDateInput").value = getTodayIso();
                }
                if (byId("memoryDateInput") && !byId("memoryDateInput").value) {
                    byId("memoryDateInput").value = getTodayIso();
                }
                renderAll();
            }

            async function handleLogout() {
                if (supabaseClient) {
                    try { await supabaseClient.auth.signOut(); } catch (e) {}
                }
                currentUser = null;
                byId("appContainer").classList.add("hidden");
                byId("authScreen").classList.remove("hidden");
            }

            function computeRingMetrics() {
                const today = getTodayIso();
                const cats = { movement: { done: 0, total: 0 }, focus: { done: 0, total: 0 }, gratitude: { done: 0, total: 0 } };
                gameData.quests.forEach(function (q) {
                    if (cats[q.category]) {
                        cats[q.category].total += 1;
                        if (q.completed) cats[q.category].done += 1;
                    }
                });

                const hasJournalToday = (gameData.journalEntries || []).some(function (e) {
                    return e.date === today;
                });
                if (cats.gratitude.total === 0) {
                    cats.gratitude.total = 1;
                    cats.gratitude.done = hasJournalToday ? 1 : 0;
                } else if (hasJournalToday && cats.gratitude.done === 0) {
                    cats.gratitude.done = 1;
                }

                ["movement", "focus", "gratitude"].forEach(function (k) {
                    const c = cats[k];
                    c.pct = c.done >= 1 ? 100 : 0;
                });
                return cats;
            }

            function checkTripleRingCompletion() {
                const m = computeRingMetrics();
                if (!gameData.tripleRingClaimedToday && m.movement.pct === 100 && m.focus.pct === 100 && m.gratitude.pct === 100) {
                    gameData.tripleRingClaimedToday = true;
                    gameData.tripleRingsCount += 1;
                    gameData.xp += 75;
                    grantBooster(1, "Triple-Ring");
                    grantMetPack(1, "Triple-Ring");
                    if (Math.random() < 0.25) grantAmiiboPack(1, "Triple-Ring-Bonus");
                    showToast("⭕ Triple-Ring geschlossen! +75 XP & +1 Booster", "success");
                }
            }

            function toggleTask(id, forceComplete) {
                const q = gameData.quests.find(function (item) { return item.id === id; });
                if (!q) return;
                const today = getTodayIso();
                const wasCompleted = q.completed;
                const nextState = typeof forceComplete === "boolean" ? forceComplete : !wasCompleted;
                if (nextState === wasCompleted) return;

                q.completed = nextState;

                if (q.completed) {
                    const isRingCat = (q.category === "movement" || q.category === "focus" || q.category === "gratitude");
                    const alreadyDoneInCat = isRingCat
                        ? gameData.quests.some(function (other) {
                            return other.id !== q.id && other.category === q.category && other.completed;
                        })
                        : false;

                    q.lastCompletedDate = today;
                    const bonusXp = alreadyDoneInCat ? 15 : 0;
                    gameData.xp += q.xp + bonusXp;
                    gameData.totalQuestsCompleted += 1;
                    if (q.category === "movement") gameData.totalMovementCompleted += 1;
                    if (gameData.streak === 0) gameData.streak = 1;
                    gameData.bestStreak = Math.max(gameData.bestStreak, gameData.streak);
                    markTodayActiveInHistory();

                    const now = new Date();
                    if (now.getHours() < 6 || (now.getHours() === 6 && now.getMinutes() < 30)) {
                        if (!gameData.secretFlags) gameData.secretFlags = {};
                        gameData.secretFlags.earlyBird = true;
                    }

                    showToast(
                        bonusXp > 0
                            ? ("✅ +" + q.xp + " XP (+" + bonusXp + " Bonus-XP)")
                            : ("✅ +" + q.xp + " XP"),
                        "success"
                    );
                    checkTripleRingCompletion();
                } else {
                    q.lastCompletedDate = null;
                    gameData.xp = Math.max(0, gameData.xp - q.xp);
                }

                checkAndUnlockBadges();
                renderAll();
                scheduleCloudSave();
            }

            function deleteTask(id) {
                const idx = gameData.quests.findIndex(function (q) { return q.id === id; });
                if (idx < 0) return;
                const removed = gameData.quests[idx];
                gameData.quests.splice(idx, 1);
                renderAll();
                scheduleCloudSave();
                showToast("Aufgabe gelöscht.", "info", function () {
                    gameData.quests.splice(Math.min(idx, gameData.quests.length), 0, removed);
                    renderAll();
                    scheduleCloudSave();
                    showToast("Aufgabe wiederhergestellt!", "success");
                });
            }

            const CATEGORY_META = {
                movement: { label: "👟 Bewegung", badge: "bg-emerald-500/15 border border-emerald-500/40 text-emerald-300" },
                focus: { label: "🎧 Fokus", badge: "bg-blue-500/15 border border-blue-500/40 text-blue-300" },
                gratitude: { label: "🙏 Dankbarkeit", badge: "bg-purple-500/15 border border-purple-500/40 text-purple-300" },
                hygiene: { label: "🪥 Pflege", badge: "bg-amber-500/15 border border-amber-500/40 text-amber-300" }
            };

            function resetTaskForm() {
                const form = byId("newTaskForm");
                if (form) {
                    form.reset();
                    form.classList.add("hidden");
                }
                if (byId("editTaskId")) byId("editTaskId").value = "";
                if (byId("taskFormTitle")) byId("taskFormTitle").textContent = "Neue Aufgabe anlegen";
                if (byId("taskFormSubmitBtn")) byId("taskFormSubmitBtn").textContent = "Speichern";
            }

            function openEditTaskForm(id) {
                const q = gameData.quests.find(function (item) { return item.id === id; });
                if (!q) return;
                if (byId("editTaskId")) byId("editTaskId").value = q.id;
                if (byId("newTaskTitle")) byId("newTaskTitle").value = q.title || "";
                if (byId("newTaskCategory")) byId("newTaskCategory").value = q.category || "movement";
                if (byId("newTaskTimeOfDay")) byId("newTaskTimeOfDay").value = q.timeOfDay || "day";
                if (byId("newTaskInterval")) byId("newTaskInterval").value = q.intervalDays || 1;
                if (byId("newTaskXp")) byId("newTaskXp").value = q.xp || 30;
                if (byId("taskFormTitle")) byId("taskFormTitle").textContent = "Aufgabe bearbeiten";
                if (byId("taskFormSubmitBtn")) byId("taskFormSubmitBtn").textContent = "Änderungen speichern";
                const form = byId("newTaskForm");
                if (form) {
                    form.classList.remove("hidden");
                    form.scrollIntoView({ behavior: "smooth", block: "center" });
                }
            }

            function addCustomTask(e) {
                e.preventDefault();
                const title = (byId("newTaskTitle").value || "").trim();
                if (!title) return;
                const editId = byId("editTaskId") ? (byId("editTaskId").value || "").trim() : "";
                const payload = {
                    title: title,
                    category: byId("newTaskCategory").value || "movement",
                    timeOfDay: byId("newTaskTimeOfDay").value || "day",
                    intervalDays: Math.max(1, Number(byId("newTaskInterval").value) || 1),
                    xp: Math.max(5, Number(byId("newTaskXp").value) || 30)
                };

                if (editId) {
                    const existing = gameData.quests.find(function (item) { return item.id === editId; });
                    if (existing) {
                        existing.title = payload.title;
                        existing.category = payload.category;
                        existing.timeOfDay = payload.timeOfDay;
                        existing.intervalDays = payload.intervalDays;
                        existing.xp = payload.xp;
                        showToast("Aufgabe aktualisiert!", "success");
                    }
                } else {
                    gameData.quests.push({
                        id: "q_" + Date.now(),
                        title: payload.title,
                        category: payload.category,
                        timeOfDay: payload.timeOfDay,
                        intervalDays: payload.intervalDays,
                        lastCompletedDate: null,
                        xp: payload.xp,
                        completed: false
                    });
                    showToast("Neue Aufgabe gespeichert!", "success");
                }

                resetTaskForm();
                renderAll();
                scheduleCloudSave();
            }

            // ==================== WOCHEN-ZIEL-KISTE & STREAK-SCHILD ====================
            function getWeeklyStats() {
                const weekDays = getCurrentWeekDays();
                const today = getTodayIso();
                let activeDays = 0;
                let weekSteps = 0;

                const dayStates = weekDays.map(function (wd) {
                    const stepLog = (gameData.stepLogs || []).find(function (s) { return s.date === wd.iso; });
                    const stepsForDay = stepLog ? (Number(stepLog.steps) || 0) : 0;
                    weekSteps += stepsForDay;

                    const hasHistory = Boolean(gameData.dailyHistory && gameData.dailyHistory[wd.iso] > 0);
                    const hasJournal = (gameData.journalEntries || []).some(function (j) { return j.date === wd.iso; });
                    const isShielded = (gameData.shieldUsedDates || []).indexOf(wd.iso) >= 0;
                    const isDone = stepsForDay > 0 || hasHistory || hasJournal;

                    if (isDone) activeDays += 1;

                    return {
                        label: wd.label,
                        iso: wd.iso,
                        dayNum: wd.dayNum,
                        isToday: wd.iso === today,
                        isDone: isDone,
                        isShielded: isShielded,
                        steps: stepsForDay
                    };
                });

                return {
                    weekKey: getIsoWeekKey(today),
                    dayStates: dayStates,
                    activeDays: activeDays,
                    weekSteps: weekSteps
                };
            }

            function claimWeeklyChest() {
                const stats = getWeeklyStats();
                if (!gameData.claimedWeeklyChests) gameData.claimedWeeklyChests = {};
                if (gameData.claimedWeeklyChests[stats.weekKey]) return;
                if (stats.activeDays < 5) {
                    showToast("Noch " + (5 - stats.activeDays) + " aktive Tage bis zur Wochen-Kiste.", "info");
                    return;
                }
                gameData.claimedWeeklyChests[stats.weekKey] = true;
                gameData.weeklyChestsOpened = (gameData.weeklyChestsOpened || 0) + 1;
                gameData.xp += 150;
                grantBooster(1, "Wochen-Ziel-Kiste");
                grantMetPack(1, "Wochen-Ziel-Kiste");
                grantAmiiboPack(1, "Wochen-Ziel-Kiste");
                checkAndUnlockBadges();
                renderAll();
                scheduleCloudSave();
                showToast("🎁 Wochen-Ziel-Kiste geöffnet! +150 XP", "success");
            }

            function renderWeeklySection() {
                const stats = getWeeklyStats();
                if (byId("weekLabelText")) {
                    byId("weekLabelText").textContent = "📦 Wochen-Bilanz (" + stats.weekKey + ")";
                }

                const shieldPill = byId("shieldStatusPill");
                const headerShield = byId("headerShieldBadge");
                if (gameData.shieldAvailable) {
                    if (shieldPill) {
                        shieldPill.className = "px-2.5 py-1 rounded-xl bg-cyan-500/15 border border-cyan-500/40 text-cyan-200 text-[11px] font-bold";
                        shieldPill.textContent = "🛡️ Streak-Schild aktiv (1/1)";
                    }
                    if (headerShield) {
                        headerShield.className = "px-2 py-1 rounded-xl bg-cyan-500/15 border border-cyan-500/40 text-cyan-300 font-extrabold text-xs";
                        headerShield.textContent = "🛡️ 1/1";
                    }
                } else {
                    if (shieldPill) {
                        shieldPill.className = "px-2.5 py-1 rounded-xl bg-slate-800 border border-slate-700 text-slate-400 text-[11px] font-bold";
                        shieldPill.textContent = "🛡️ Schild genutzt (Mo neu)";
                    }
                    if (headerShield) {
                        headerShield.className = "px-2 py-1 rounded-xl bg-slate-800 border border-slate-700 text-slate-500 font-extrabold text-xs";
                        headerShield.textContent = "🛡️ 0/1";
                    }
                }

                const grid = byId("weekDaysGrid");
                if (grid) {
                    grid.innerHTML = "";
                    stats.dayStates.forEach(function (d) {
                        const cell = document.createElement("div");
                        let cls = "rounded-xl p-2 flex flex-col items-center justify-center text-center border ";
                        let icon = "·";
                        if (d.isDone) {
                            cls += "bg-emerald-500/20 border-emerald-500/50 text-emerald-200";
                            icon = "✅";
                        } else if (d.isShielded) {
                            cls += "bg-cyan-500/20 border-cyan-500/50 text-cyan-200";
                            icon = "🛡️";
                        } else if (d.isToday) {
                            cls += "bg-slate-950 border-amber-400/70 text-white";
                            icon = "⏳";
                        } else {
                            cls += "bg-slate-950/70 border-slate-800 text-slate-500";
                        }
                        cell.className = cls;
                        cell.innerHTML =
                            '<span class="text-[10px] font-bold">' + d.label + "</span>" +
                            '<span class="text-xs my-0.5">' + icon + "</span>" +
                            '<span class="text-[9px] font-mono opacity-80">' + d.dayNum + ".</span>";
                        grid.appendChild(cell);
                    });
                }

                const isClaimed = Boolean(gameData.claimedWeeklyChests && gameData.claimedWeeklyChests[stats.weekKey]);
                const pct = Math.min(100, Math.round((stats.activeDays / 5) * 100));

                if (byId("weeklyChestStatusText")) {
                    byId("weeklyChestStatusText").textContent = isClaimed
                        ? "✅ Wochen-Ziel-Kiste bereits abgeholt!"
                        : (Math.min(5, stats.activeDays) + " / 5 aktive Tage für die Wochen-Kiste");
                }
                if (byId("weeklyStepsSummaryText")) {
                    byId("weeklyStepsSummaryText").textContent = "Wochenschritte: " + formatNumberDe(stats.weekSteps) + " / 56.000";
                }
                if (byId("weeklyChestBar")) {
                    byId("weeklyChestBar").style.width = pct + "%";
                }

                const btn = byId("claimWeeklyChestBtn");
                if (btn) {
                    if (isClaimed) {
                        btn.disabled = true;
                        btn.className = "px-3.5 py-2 rounded-xl bg-emerald-950/60 border border-emerald-500/40 text-emerald-300 font-extrabold text-xs";
                        btn.textContent = "✅ Geöffnet";
                    } else if (stats.activeDays >= 5) {
                        btn.disabled = false;
                        btn.className = "px-3.5 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-extrabold text-xs shadow animate-pulse cursor-pointer";
                        btn.textContent = "🎁 Kiste öffnen (+150 XP)";
                    } else {
                        btn.disabled = true;
                        btn.className = "px-3.5 py-2 rounded-xl bg-slate-800 text-slate-400 font-extrabold text-xs";
                        btn.textContent = "🔒 5 Tage nötig (+150 XP)";
                    }
                }
            }

            // ==================== ZUFALLS-ERINNERUNG („DAMALS AM...“) ====================
            function getAllCombinedMemories() {
                const items = [];
                (gameData.daughterMemories || []).forEach(function (m) {
                    const txt = m.text || m.content || m.quote || m.note || m.title || "";
                    if (txt) {
                        items.push({ type: "👧 Tochter-Moment", date: m.date, text: txt });
                    }
                });
                (gameData.journalEntries || []).forEach(function (j) {
                    const txt = j.text || j.content || j.note || j.message || "";
                    if (txt) {
                        items.push({ type: "🙏 Dankbarkeit", date: j.date, text: txt });
                    }
                });
                return items;
            }

            function renderRandomMemoryCard() {
                const card = byId("randomMemoryCard");
                if (!card) return;
                const pool = getAllCombinedMemories();
                if (pool.length === 0) {
                    card.classList.add("hidden");
                    return;
                }
                card.classList.remove("hidden");
                const pick = pool[randomMemoryPointer % pool.length];
                if (byId("randomMemoryBadge")) {
                    byId("randomMemoryBadge").textContent = "🕰️ Damals am " + formatDeDate(pick.date) + " • " + pick.type;
                }
                if (byId("randomMemoryText")) {
                    byId("randomMemoryText").textContent = "„" + pick.text + "“";
                }
            }

            // ==================== SCHRITTE & KILOMETER LOGIK + 1-KLICK ====================
            function autoCompleteStepQuestsIfEligible(todaySteps, triggerWalkingPad) {
                if (todaySteps >= 8000) {
                    const stepQuest = gameData.quests.find(function (q) {
                        return q.id === "q_steps" || (q.category === "movement" && q.title.toLowerCase().indexOf("schritte") >= 0);
                    });
                    if (stepQuest && !stepQuest.completed) {
                        toggleTask(stepQuest.id, true);
                    }
                }
                if (triggerWalkingPad) {
                    const walkQuest = gameData.quests.find(function (q) {
                        return q.id === "q_walk" || (q.category === "movement" && q.title.toLowerCase().indexOf("walking") >= 0);
                    });
                    if (walkQuest && !walkQuest.completed) {
                        toggleTask(walkQuest.id, true);
                    }
                }
            }

            function addQuickStepsToday(deltaSteps, triggerWalkingPad) {
                const today = getTodayIso();
                const existingIdx = gameData.stepLogs.findIndex(function (item) { return item.date === today; });
                const oldSteps = existingIdx >= 0 ? (Number(gameData.stepLogs[existingIdx].steps) || 0) : 0;
                const oldKm = existingIdx >= 0 ? (Number(gameData.stepLogs[existingIdx].km) || 0) : 0;
                const newSteps = oldSteps + deltaSteps;
                const deltaKm = deltaSteps * 0.00078;
                const newKm = Math.round((oldKm + deltaKm) * 100) / 100;

                const oldXp = calcStepXp(oldSteps);
                const newXp = calcStepXp(newSteps);
                const xpDiff = Math.max(0, newXp - oldXp);

                if (existingIdx >= 0) {
                    gameData.stepLogs[existingIdx] = { date: today, steps: newSteps, km: newKm };
                } else {
                    gameData.stepLogs.push({ date: today, steps: newSteps, km: newKm });
                }

                gameData.stepLogs.sort(function (a, b) { return b.date.localeCompare(a.date); });
                gameData.xp = Math.max(0, (gameData.xp || 0) + xpDiff);
                if (gameData.streak === 0) gameData.streak = 1;
                gameData.bestStreak = Math.max(gameData.bestStreak, gameData.streak);
                markTodayActiveInHistory();

                if (new Date().getHours() >= 22) {
                    if (!gameData.secretFlags) gameData.secretFlags = {};
                    gameData.secretFlags.nightOwl = true;
                }

                processStepRewards(today, oldSteps, newSteps);
                if (!gameData.claimedStepMilestones) gameData.claimedStepMilestones = {};

                if (triggerWalkingPad === 30) {
                    const wp30Key = today + "_wp30";
                    if (!gameData.claimedStepMilestones[wp30Key]) {
                        awardRandomPokemon("WP-30", wp30Key, false);
                        gameData.xp = (Number(gameData.xp) || 0) + 25;

                        grantMetPack(1, "Walking Pad 30 Min.");
                        if (Math.random() < 0.5) {
                            grantAmiiboPack(1, "Walking Pad 30 Min.");
                        }
                    }
                }
			else if (triggerWalkingPad === 60) {
                    const wp60Key = today + "_wp60";
                    if (!gameData.claimedStepMilestones[wp60Key]) {
                        let drop = rollGen1To3Pokemon(false);
                        // Erhöhte Shiny-Chance 1:4 für 60 Min. Walking Pad
                        if (!drop.shiny && Math.floor(Math.random() * 4) === 0) {
                            drop.shiny = true;
                        }
                        awardRandomPokemon("WP-60", wp60Key, false, drop);
                        grantBooster(1, "Walking Pad 60 Min.");
                        grantMetPack(1, "Walking Pad 60 Min.");
                        grantAmiiboPack(1, "Walking Pad 60 Min.");
                    }
                }
                autoCompleteStepQuestsIfEligible(newSteps, Boolean(triggerWalkingPad));
                checkAndUnlockBadges();
                renderAll();
                scheduleCloudSave();
                showToast("👟 Heute: " + formatNumberDe(newSteps) + " Schritte (+" + xpDiff + " XP)", "success");
            }

            function handleSaveStepLog(e) {
                e.preventDefault();
                const dateVal = (byId("stepsDateInput").value || "").trim() || getTodayIso();
                const stepsVal = Math.max(0, Math.round(Number(byId("stepsCountInput").value) || 0));
                if (stepsVal <= 0) {
                    showToast("Bitte gültige Schrittzahl eingeben.", "error");
                    return;
                }

                const rawKm = byId("stepsKmInput").value;
                const kmVal = (rawKm !== "" && Number(rawKm) > 0)
                    ? Math.round(Number(rawKm) * 100) / 100
                    : Math.round((stepsVal * 0.00078) * 100) / 100;

                const newXp = calcStepXp(stepsVal);
                const existingIdx = gameData.stepLogs.findIndex(function (item) { return item.date === dateVal; });

                let prevStepsForDate = 0;
                if (existingIdx >= 0) {
                    prevStepsForDate = Number(gameData.stepLogs[existingIdx].steps) || 0;
                    const oldXp = calcStepXp(prevStepsForDate);
                    const xpDiff = newXp - oldXp;

                    gameData.stepLogs[existingIdx] = { date: dateVal, steps: stepsVal, km: kmVal };
                    gameData.xp = Math.max(0, (gameData.xp || 0) + xpDiff);

                    const xpText = xpDiff >= 0 ? ("+" + xpDiff + " XP") : (xpDiff + " XP");
                    showToast("👟 " + formatDeDate(dateVal) + " aktualisiert (" + xpText + ")", "success");
                } else {
                    gameData.stepLogs.push({ date: dateVal, steps: stepsVal, km: kmVal });
                    gameData.xp = Math.max(0, (gameData.xp || 0) + newXp);
                    showToast("👟 +" + formatNumberDe(stepsVal) + " Schritte • +" + newXp + " XP", "success");
                }

                processStepRewards(dateVal, prevStepsForDate, stepsVal);

                if (dateVal === getTodayIso()) {
                    if (gameData.streak === 0) gameData.streak = 1;
                    gameData.bestStreak = Math.max(gameData.bestStreak, gameData.streak);
                    markTodayActiveInHistory();
                    if (new Date().getHours() >= 22) {
                        if (!gameData.secretFlags) gameData.secretFlags = {};
                        gameData.secretFlags.nightOwl = true;
                    }
                    autoCompleteStepQuestsIfEligible(stepsVal, false);
                }

                gameData.stepLogs.sort(function (a, b) {
                    return b.date.localeCompare(a.date);
                });

                byId("stepsCountInput").value = "";
                byId("stepsKmInput").value = "";
                checkAndUnlockBadges();
                renderAll();
                scheduleCloudSave();
            }

            function deleteStepLog(dateStr) {
                const idx = gameData.stepLogs.findIndex(function (item) { return item.date === dateStr; });
                if (idx < 0) return;
                const removed = gameData.stepLogs[idx];
                const lostXp = calcStepXp(removed.steps);
                gameData.xp = Math.max(0, (gameData.xp || 0) - lostXp);
                gameData.stepLogs.splice(idx, 1);
                renderAll();
                scheduleCloudSave();
                showToast("Eintrag gelöscht.", "info", function () {
                    gameData.stepLogs.splice(Math.min(idx, gameData.stepLogs.length), 0, removed);
                    gameData.stepLogs.sort(function (a, b) { return b.date.localeCompare(a.date); });
                    gameData.xp = (gameData.xp || 0) + lostXp;
                    renderAll();
                    scheduleCloudSave();
                    showToast("Schritte wiederhergestellt!", "success");
                });
            }

            function renderStepsPanel() {
                const logs = Array.isArray(gameData.stepLogs) ? gameData.stepLogs : [];
                let totalSteps = 0;
                let totalKm = 0;
                logs.forEach(function (l) {
                    totalSteps += Number(l.steps) || 0;
                    totalKm += Number(l.km) || 0;
                });
                totalKm = Math.round(totalKm * 100) / 100;
                const daysCount = logs.length;
                const avgSteps = daysCount > 0 ? Math.round(totalSteps / daysCount) : 0;

                if (byId("stepsTotalCount")) byId("stepsTotalCount").textContent = formatNumberDe(totalSteps);
                if (byId("stepsTotalKm")) byId("stepsTotalKm").textContent = formatNumberDe(totalKm, 1) + " km";
                if (byId("stepsAvgDaily")) byId("stepsAvgDaily").textContent = formatNumberDe(avgSteps);
                if (byId("stepsDaysCount")) byId("stepsDaysCount").textContent = String(daysCount);

                const yearTarget = 4000000;
                const yearPct = Math.min(100, Math.round((totalSteps / yearTarget) * 1000) / 10);
                if (byId("stepsYearGoalSub")) byId("stepsYearGoalSub").textContent = formatNumberDe(totalSteps) + " / 4.000.000 Schritte";
                if (byId("stepsYearGoalPct")) byId("stepsYearGoalPct").textContent = formatNumberDe(yearPct, 1) + " %";
                if (byId("stepsYearGoalBar")) byId("stepsYearGoalBar").style.width = yearPct + "%";

                // 4M Prognose-Datum
                if (byId("stepsYearProjDate")) {
                    const remYear = Math.max(0, yearTarget - totalSteps);
                    if (remYear === 0) {
                        byId("stepsYearProjDate").textContent = "🎉 4M erreicht!";
                    } else if (avgSteps > 0) {
                        const daysLeft = Math.ceil(remYear / avgSteps);
                        const projDt = new Date();
                        projDt.setDate(projDt.getDate() + daysLeft);
                        byId("stepsYearProjDate").textContent = "Prognose: " + projDt.toLocaleDateString("de-DE");
                    } else {
                        byId("stepsYearProjDate").textContent = "Prognose: --.--.2026";
                    }
                }

                // Heute 3-Zonen-Leiste & 30-Tage-Geist
                const todayIso = getTodayIso();
                const todayEntry = logs.find(function (l) { return l.date === todayIso; });
                const todaySteps = todayEntry ? (Number(todayEntry.steps) || 0) : 0;
                if (byId("todayStepsZoneBadge")) byId("todayStepsZoneBadge").textContent = formatNumberDe(todaySteps) + " Schritte";
                if (byId("zoneBar1")) byId("zoneBar1").style.width = Math.min(45.5, (todaySteps / 11000) * 100) + "%";
                if (byId("zoneBar2")) byId("zoneBar2").style.width = todaySteps > 5000 ? Math.min(27.3, ((todaySteps - 5000) / 11000) * 100) + "%" : "0%";
                if (byId("zoneBar3")) byId("zoneBar3").style.width = todaySteps > 8000 ? Math.min(27.2, ((todaySteps - 8000) / 11000) * 100) + "%" : "0%";

                const last30Logs = logs.slice(0, 30);
                const avg30 = last30Logs.length > 0
                    ? Math.round(last30Logs.reduce(function (acc, item) { return acc + (Number(item.steps) || 0); }, 0) / last30Logs.length)
                    : 0;
                const diffGhost = todaySteps - avg30;
                if (byId("ghostCompareText")) {
                    byId("ghostCompareText").textContent = "👻 vs. 30d-Schnitt (" + formatNumberDe(avg30) + "): " + (diffGhost >= 0 ? "+" : "") + formatNumberDe(diffGhost) + " Schritte";
                }

                // Wochen-Boss (56.000 Schritte) & Sprite-Vorschau
                const wkKey = getIsoWeekKey(todayIso);
                const bossInfo = ensureWeeklyBoss(wkKey);
                const wStats = getWeeklyStats();
                const bossMax = 56000;
                const bossRem = Math.max(0, bossMax - wStats.weekSteps);
                const bossDefeated = bossRem === 0 || bossInfo.claimed;

                if (byId("weeklyBossHpText")) {
                    byId("weeklyBossHpText").textContent = bossDefeated ? "BESIEGT! 🎉" : (formatNumberDe(bossRem) + " / 56.000 HP");
                }
                if (byId("weeklyBossBar")) {
                    byId("weeklyBossBar").style.width = Math.round((bossRem / bossMax) * 100) + "%";
                }
                const bossImg = byId("weeklyBossSprite");
                const bossSlot = byId("weeklyBossSlot");
                const bossStar = byId("weeklyBossShinyStar");
                if (bossImg && bossSlot) {
                    bossImg.src = getPokemonSpriteUrl(bossInfo.id, bossInfo.shiny);
                    if (bossDefeated) {
                        bossImg.className = "w-11 h-11 object-contain";
                        bossSlot.className = "w-12 h-12 rounded-xl bg-amber-500/15 border border-amber-400 flex items-center justify-center shrink-0 relative";
                        if (bossStar && bossInfo.shiny) bossStar.classList.remove("hidden");
                        if (byId("weeklyBossSubText")) byId("weeklyBossSubText").textContent = "Freigeschaltet: #" + String(bossInfo.id).padStart(3, "0") + (bossInfo.shiny ? " ✨ Shiny!" : "");
                    } else {
                        bossImg.className = "w-11 h-11 object-contain brightness-0 invert opacity-25";
                        bossSlot.className = "w-12 h-12 rounded-xl bg-slate-950 border border-dashed border-slate-700 flex items-center justify-center shrink-0 relative";
                        if (bossStar) bossStar.classList.add("hidden");
                        if (byId("weeklyBossSubText")) byId("weeklyBossSubText").textContent = "Besiege den Boss bis Sonntag für Gen 1–3 Legendär";
                    }
                }

                // 15.000-Schritte-Ei
                const eggCur = gameData.eggStepsProgress || 0;
                if (byId("eggProgressText")) byId("eggProgressText").textContent = formatNumberDe(eggCur) + " / 15.000";
                if (byId("eggProgressBar")) byId("eggProgressBar").style.width = Math.min(100, (eggCur / 15000) * 100) + "%";

                let completedMilestones = 0;
                let nextMilestone = null;

                DISTANCE_MILESTONES.forEach(function (m) {
                    if (totalKm >= m.km) {
                        completedMilestones += 1;
                    } else if (!nextMilestone) {
                        nextMilestone = m;
                    }
                });

                if (byId("distanceMilestonesCounter")) {
                    byId("distanceMilestonesCounter").textContent = completedMilestones + " / " + DISTANCE_MILESTONES.length + " geschafft";
                }

                if (nextMilestone) {
                    const pctNext = Math.min(100, Math.round((totalKm / nextMilestone.km) * 100));
                    const remaining = Math.max(0, Math.round((nextMilestone.km - totalKm) * 10) / 10);
                    if (byId("nextDistTitle")) byId("nextDistTitle").textContent = nextMilestone.icon + " Nächstes Ziel: " + nextMilestone.title + " (" + formatNumberDe(nextMilestone.km) + " km)";
                    if (byId("nextDistPct")) byId("nextDistPct").textContent = pctNext + " %";
                    if (byId("nextDistBar")) byId("nextDistBar").style.width = pctNext + "%";
                    if (byId("nextDistSub")) byId("nextDistSub").textContent = formatNumberDe(totalKm, 1) + " / " + formatNumberDe(nextMilestone.km) + " km • Noch " + formatNumberDe(remaining, 1) + " km";
                } else {
                    if (byId("nextDistTitle")) byId("nextDistTitle").textContent = "🌍 Alle 12 Realwelt-Distanzen abgeschlossen!";
                    if (byId("nextDistPct")) byId("nextDistPct").textContent = "100 %";
                    if (byId("nextDistBar")) byId("nextDistBar").style.width = "100%";
                    if (byId("nextDistSub")) byId("nextDistSub").textContent = formatNumberDe(totalKm, 1) + " km insgesamt gelaufen!";
                }

                const distGrid = byId("distanceMilestonesGrid");
                if (distGrid) {
                    distGrid.innerHTML = "";
                    DISTANCE_MILESTONES.forEach(function (m) {
                        const done = totalKm >= m.km;
                        const pct = Math.min(100, Math.round((totalKm / m.km) * 100));
                        const card = document.createElement("div");
                        card.className = done
                            ? "bg-emerald-950/30 border border-emerald-500/40 rounded-2xl p-3 space-y-1.5"
                            : "bg-slate-950/80 border border-slate-800 rounded-2xl p-3 space-y-1.5";
                        card.innerHTML =
                            '<div class="flex items-center justify-between gap-2">' +
                                '<span class="text-xs font-bold ' + (done ? "text-emerald-300" : "text-white") + '">' + m.icon + " " + m.title + "</span>" +
                                '<span class="text-[11px] font-extrabold ' + (done ? "text-emerald-400" : "text-slate-300") + '">' + (done ? "✅ " : "") + formatNumberDe(m.km) + " km</span>" +
                            "</div>" +
                            '<p class="text-[11px] text-slate-400 leading-snug">' + m.desc + "</p>" +
                            '<div class="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden">' +
                                '<div class="h-full ' + (done ? "bg-emerald-400" : "bg-cyan-500") + ' rounded-full" style="width: ' + pct + '%;"></div>' +
                            "</div>";
                        distGrid.appendChild(card);
                    });
                }

                const listEl = byId("stepsHistoryList");
                if (byId("stepsHistoryCount")) byId("stepsHistoryCount").textContent = logs.length + " Einträge";
                if (listEl) {
                    listEl.innerHTML = "";
                    if (logs.length === 0) {
                        listEl.innerHTML = '<p class="text-xs text-slate-500 text-center py-4">Noch keine Schritte eingetragen.</p>';
                        return;
                    }
                    logs.slice(0, 30).forEach(function (entry) {
                        const row = document.createElement("div");
                        row.className = "flex items-center justify-between gap-2 bg-slate-950/90 border border-slate-800/90 rounded-xl px-3.5 py-2.5";
                        const goalHit = entry.steps >= 8000;
                        const dayXp = calcStepXp(entry.steps);
                        row.innerHTML =
                            '<div class="flex items-center gap-2 min-w-0 flex-wrap">' +
                                '<span class="text-xs font-mono text-slate-400 shrink-0">' + formatDeDate(entry.date) + "</span>" +
                                '<span class="text-xs font-extrabold ' + (goalHit ? "text-emerald-400" : "text-white") + '">' + formatNumberDe(entry.steps) + " Schritte</span>" +
                                '<span class="text-xs font-semibold text-cyan-400">• ' + formatNumberDe(entry.km, 2) + " km</span>" +
                                '<span class="text-[11px] font-bold text-amber-300">• +' + dayXp + " XP</span>" +
                            "</div>";
                        const delBtn = document.createElement("button");
                        delBtn.type = "button";
                        delBtn.className = "text-xs text-slate-500 hover:text-red-400 px-2 py-1 cursor-pointer";
                        delBtn.textContent = "✕";
                        delBtn.addEventListener("click", function () { deleteStepLog(entry.date); });
                        row.appendChild(delBtn);
                        listEl.appendChild(row);
                    });
                }
            }

            // ==================== JOURNAL, TRESOR, TOCHTER ====================
            function handleSaveJournalEntry(e) {
                e.preventDefault();
                const gratitude = (byId("journalTextInput").value || "").trim();
                const diary = (byId("journalDiaryInput").value || "").trim();
                if (!gratitude && !diary) {
                    showToast("Schreib zuerst eine Notiz oder einen Dankbarkeits-Moment.", "error");
                    return;
                }
                const _jToday = getTodayIso();
                if (gameData.lastJournalDate !== _jToday) {
                    const _y = new Date(_jToday + "T12:00:00");
                    _y.setDate(_y.getDate() - 1);
                    const _yIso = _y.toISOString().slice(0, 10);
                    gameData.journalStreak = (gameData.lastJournalDate === _yIso) ? (Number(gameData.journalStreak || 0) + 1) : 1;
                    gameData.lastJournalDate = _jToday;
                }
                gameData.journalEntries.unshift({
                    id: "j_" + Date.now(),
                    date: getTodayIso(),
                    tags: selectedJournalTags.slice(),
                    mood: selectedJournalMood,
                    text: gratitude,
                    diary: diary
                });
                gameData.xp += 30;
                if (gameData.streak === 0) gameData.streak = 1;
                gameData.bestStreak = Math.max(gameData.bestStreak, gameData.streak);
                markTodayActiveInHistory();
                byId("journalTextInput").value = "";
                byId("journalDiaryInput").value = "";
                checkTripleRingCompletion();
                checkAndUnlockBadges();
                renderAll();
                scheduleCloudSave();
                showToast("🙏 Dankbarkeits-Moment gespeichert! +30 XP", "success");
            }

            function handleAddPerspectiveAnchor(e) {
                e.preventDefault();
                const val = (byId("newAnchorInput").value || "").trim();
                if (!val) return;
                gameData.perspectiveAnchors.push(val);
                currentAnchorIndex = gameData.perspectiveAnchors.length - 1;
                byId("newAnchorInput").value = "";
                byId("newAnchorForm").classList.add("hidden");
                renderJournal();
                scheduleCloudSave();
            }

            function handleSaveVault(e) {
                e.preventDefault();
                const text = (byId("vaultTextInput").value || "").trim();
                if (!text) return;
                gameData.vaultItems.unshift({ id: "v_" + Date.now(), date: getTodayIso(), text: text });
                gameData.totalVaultCount += 1;
                gameData.xp += 25;
                byId("vaultTextInput").value = "";
                checkAndUnlockBadges();
                renderAll();
                scheduleCloudSave();
                showToast("🔒 Im Tresor eingeschlossen! +25 XP", "info");
            }

            function handleSaveMemory(e) {
                e.preventDefault();
                const text = (byId("memoryTextInput").value || "").trim();
                if (!text) return;
                gameData.daughterMemories.unshift({
                    id: "m_" + Date.now(),
                    categoryId: byId("memoryCategorySelect").value || "mcat_quotes",
                    date: byId("memoryDateInput").value || getTodayIso(),
                    text: text
                });
                gameData.xp += 25;
                byId("memoryTextInput").value = "";
                checkAndUnlockBadges();
                renderAll();
                scheduleCloudSave();
                showToast("👧 Erinnerung gespeichert! +25 XP", "success");
            }

            // ==================== SVG-ORDEN GENERATOR & ALBUM (55 ORDEN) ====================
            const SVG_MEDAL_ICONS = {
                flame: '<path d="M12 3c.5 3-2 5-2 8a4 4 0 0 0 8 0c0-2-1-4-2-5-.5 2-2 3-2 1 0-1.5-1-3-2-4Z"/>',
                shield: '<path d="M12 3 5 6v5c0 4.5 3 8.5 7 10 4-1.5 7-5.5 7-10V6l-7-3Z"/>',
                crown: '<path d="M4 17h16l-1.5-8-4 3L12 6l-2.5 6-4-3L4 17Z"/>',
                rings: '<circle cx="12" cy="12" r="7" fill="none" stroke-width="2"/><circle cx="12" cy="12" r="4" fill="none" stroke-width="2"/>',
                footsteps: '<path d="M8 14c-1.5 0-2.5-1.5-2.5-3.5S6.5 7 8 7s2.5 1.5 2.5 3.5S9.5 14 8 14Zm8 3c-1.5 0-2.5-1.5-2.5-3.5S14.5 10 16 10s2.5 1.5 2.5 3.5S17.5 17 16 17Z"/>',
                mountain: '<path d="m3 18 6-10 4 6 2-3 6 7H3Z"/>',
                globe: '<circle cx="12" cy="12" r="8" fill="none" stroke-width="2"/><path d="M4 12h16M12 4a12 12 0 0 1 0 16M12 4a12 12 0 0 0 0 16" fill="none" stroke-width="1.6"/>',
                compass: '<circle cx="12" cy="12" r="8" fill="none" stroke-width="2"/><path d="m14.5 9.5-1.5 5-5 1.5 1.5-5 5-1.5Z"/>',
                bolt: '<path d="M13 2 5 13h6l-1 9 9-12h-6l0-8Z"/>',
                sword: '<path d="M14.5 4.5 19.5 9.5l-9 9L5.5 13.5l9-9ZM4 20l3.5-3.5"/>',
                book: '<path d="M5 4h11a2 2 0 0 1 2 2v14H7a2 2 0 0 1-2-2V4Z" fill="none" stroke-width="2"/><path d="M5 18h13"/>',
                sparkle: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3Z"/>',
                card: '<rect x="6" y="3" width="12" height="18" rx="2" fill="none" stroke-width="2"/><circle cx="12" cy="12" r="2.5"/>',
                star: '<path d="m12 3 2.6 5.3 5.9.9-4.2 4.1 1 5.9L12 16.4l-5.3 2.8 1-5.9-4.2-4.1 5.9-.9L12 3Z"/>',
                gem: '<path d="M6 4h12l3 5-9 11L3 9l3-5Z" fill="none" stroke-width="2"/>',
                cube: '<path d="M12 3 4 7.5v9L12 21l8-4.5v-9L12 3Z" fill="none" stroke-width="2"/><path d="M4 7.5 12 12l8-4.5M12 12v9" fill="none" stroke-width="1.8"/>',
                trophy: '<path d="M7 4h10v5a5 5 0 0 1-10 0V4Z" fill="none" stroke-width="2"/><path d="M12 14v5M8 19h8" fill="none" stroke-width="2"/>',
                sun: '<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M18.4 5.6 17 7M7 17l-1.4 1.4" stroke-width="2" stroke-linecap="round"/>',
                lock: '<rect x="6" y="11" width="12" height="9" rx="2" fill="none" stroke-width="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3" fill="none" stroke-width="2"/>',
                heart: '<path d="M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.5A4 4 0 0 1 19 10c0 5.5-7 10-7 10Z"/>',
                moon: '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5Z"/>',
                question: '<path d="M9.5 9a2.5 2.5 0 0 1 5 0c0 1.8-2.5 2.2-2.5 4" fill="none" stroke-width="2.2" stroke-linecap="round"/><circle cx="12" cy="17" r="1.2"/>'
            };

            function buildSvgMedalHtml(rarity, iconKey, isUnlocked, isHiddenSecret, sizePx) {
                const sz = sizePx || 60;
                const palettes = {
                    bronze: { c1: "#f59e0b", c2: "#b45309", ring: "#fbbf24", icon: "#fef3c7", ribbon: "#92400e" },
                    silver: { c1: "#e2e8f0", c2: "#64748b", ring: "#f1f5f9", icon: "#ffffff", ribbon: "#475569" },
                    gold: { c1: "#fde047", c2: "#ca8a04", ring: "#fef08a", icon: "#fffbeb", ribbon: "#a16207" },
                    diamond: { c1: "#67e8f9", c2: "#0284c7", ring: "#cffafe", icon: "#ecfeff", ribbon: "#1d4ed8" },
                    locked: { c1: "#334155", c2: "#0f172a", ring: "#475569", icon: "#64748b", ribbon: "#1e293b" }
                };
                const p = (!isUnlocked || isHiddenSecret) ? palettes.locked : (palettes[rarity] || palettes.bronze);
                const gradId = "mg_" + rarity + "_" + (isUnlocked ? "u" : "l");
                const path = isHiddenSecret ? SVG_MEDAL_ICONS.question : (SVG_MEDAL_ICONS[iconKey] || SVG_MEDAL_ICONS.star);

                return '<svg width="' + sz + '" height="' + sz + '" viewBox="0 0 64 64" class="shrink-0 drop-shadow">' +
                    '<defs><linearGradient id="' + gradId + '" x1="0" y1="0" x2="1" y2="1">' +
                        '<stop offset="0%" stop-color="' + p.c1 + '"/>' +
                        '<stop offset="100%" stop-color="' + p.c2 + '"/>' +
                    '</linearGradient></defs>' +
                    '<path d="M22 40 L18 58 L32 51 L46 58 L42 40 Z" fill="' + p.ribbon + '" opacity="0.9"/>' +
                    '<polygon points="32,4 54,16 54,40 32,52 10,40 10,16" fill="url(#' + gradId + ')" stroke="' + p.ring + '" stroke-width="2.5"/>' +
                    '<circle cx="32" cy="28" r="15" fill="rgba(2,6,23,0.42)" stroke="' + p.ring + '" stroke-width="1.5" stroke-opacity="0.7"/>' +
                    '<g transform="translate(20,16)" fill="' + p.icon + '" stroke="' + p.icon + '" stroke-width="0.6">' + path + '</g>' +
                '</svg>';
            }

            function openBadgeModal(badgeId) {
                const badge = BADGE_CATALOG.find(function (b) { return b.id === badgeId; });
                if (!badge) return;
                selectedModalBadgeId = badge.id;

                const cur = badge.current(gameData);
                const isUnlocked = cur >= badge.target || Boolean(gameData.unlockedBadgeDates && gameData.unlockedBadgeDates[badge.id]);
                const isHiddenSecret = Boolean(badge.secret && !isUnlocked);
                const rStyle = RARITY_STYLES[badge.rarity] || RARITY_STYLES.bronze;

                if (byId("modalRarityBadge")) {
                    byId("modalRarityBadge").className = "px-2.5 py-1 rounded-full text-[11px] font-extrabold " +
                        (isHiddenSecret ? "bg-indigo-950 text-indigo-200 border border-indigo-500/50" : rStyle.badgeBg);
                    byId("modalRarityBadge").textContent = (isHiddenSecret ? "🕵️ Geheim-Erfolg" : rStyle.label) + " • #" + badge.num;
                }

                const artContainer = byId("modalArtworkContainer");
                if (artContainer) {
                    artContainer.innerHTML = buildSvgMedalHtml(badge.rarity, badge.svg, isUnlocked, isHiddenSecret, 132);
                }

                if (byId("modalBadgeTitle")) {
                    byId("modalBadgeTitle").textContent = isHiddenSecret ? "Geheimer Erfolg #" + badge.num : badge.title;
                }
                if (byId("modalBadgeDesc")) {
                    byId("modalBadgeDesc").textContent = isHiddenSecret
                        ? "Entdecke diesen versteckten Erfolg durch besondere Aktivitäten im Alltag!"
                        : badge.desc;
                }
                if (byId("modalBadgeProgress")) {
                    const unlDate = gameData.unlockedBadgeDates && gameData.unlockedBadgeDates[badge.id];
                    byId("modalBadgeProgress").textContent = isUnlocked
                        ? ("✨ Freigeschaltet" + (unlDate ? " am " + formatDeDate(unlDate) : ""))
                        : (isHiddenSecret ? "Status: Noch unentdeckt (???)" : ("Fortschritt: " + formatNumberDe(Math.min(cur, badge.target)) + " / " + formatNumberDe(badge.target)));
                }
                if (byId("modalBadgeCatLabel")) {
                    byId("modalBadgeCatLabel").textContent = BADGE_CATEGORY_LABELS[badge.cat] || "Erfolg";
                }

                const modal = byId("badgeDetailModal");
                if (modal) modal.classList.remove("hidden");
            }

            function closeBadgeModal() {
                selectedModalBadgeId = null;
                const modal = byId("badgeDetailModal");
                if (modal) modal.classList.add("hidden");
            }

            function renderAlbum() {
                let unlockedCount = 0;
                BADGE_CATALOG.forEach(function (b) {
                    const isUnl = b.current(gameData) >= b.target || Boolean(gameData.unlockedBadgeDates && gameData.unlockedBadgeDates[b.id]);
                    if (isUnl) unlockedCount += 1;
                });

                const totalCount = BADGE_CATALOG.length;
                const albumPct = Math.round((unlockedCount / totalCount) * 100);

                if (byId("badgesCounter")) byId("badgesCounter").textContent = unlockedCount + " / " + totalCount + " freigeschaltet";
                if (byId("albumCompletionPct")) byId("albumCompletionPct").textContent = albumPct + "%";
                if (byId("albumCompletionBar")) byId("albumCompletionBar").style.width = albumPct + "%";

                document.querySelectorAll(".album-filter-btn").forEach(function (btn) {
                    const f = btn.getAttribute("data-album-filter");
                    if (f === albumFilter) {
                        btn.className = "album-filter-btn px-3 py-1.5 rounded-xl text-xs font-bold bg-amber-500 text-slate-950 transition cursor-pointer";
                    } else {
                        btn.className = "album-filter-btn px-3 py-1.5 rounded-xl text-xs font-bold bg-slate-950 text-slate-200 border border-slate-700 hover:border-slate-500 transition cursor-pointer";
                    }
                });

                const grid = byId("badgesGrid");
                if (!grid) return;
                grid.innerHTML = "";

                let visibleBadges = BADGE_CATALOG.filter(function (badge) {
                    const isUnl = badge.current(gameData) >= badge.target || Boolean(gameData.unlockedBadgeDates && gameData.unlockedBadgeDates[badge.id]);
                    if (albumFilter === "all") return true;
                    if (albumFilter === "unlocked") return isUnl;
                    return badge.cat === albumFilter;
                });

                if (albumSortAlmostDone) {
                    visibleBadges = visibleBadges.slice().sort(function (a, b) {
                        const aUnl = a.current(gameData) >= a.target || Boolean(gameData.unlockedBadgeDates && gameData.unlockedBadgeDates[a.id]);
                        const bUnl = b.current(gameData) >= b.target || Boolean(gameData.unlockedBadgeDates && gameData.unlockedBadgeDates[b.id]);
                        if (aUnl !== bUnl) return aUnl ? 1 : -1;
                        const aPct = a.secret && !aUnl ? 0 : Math.min(1, a.current(gameData) / a.target);
                        const bPct = b.secret && !bUnl ? 0 : Math.min(1, b.current(gameData) / b.target);
                        return bPct - aPct;
                    });
                }

                if (visibleBadges.length === 0) {
                    grid.innerHTML = '<p class="col-span-full text-xs text-slate-500 text-center py-8">Noch keine Orden in dieser Ansicht.</p>';
                    return;
                }

                visibleBadges.forEach(function (badge) {
                    const cur = badge.current(gameData);
                    const isUnl = cur >= badge.target || Boolean(gameData.unlockedBadgeDates && gameData.unlockedBadgeDates[badge.id]);
                    const isHiddenSecret = Boolean(badge.secret && !isUnl);
                    const pct = isHiddenSecret ? 0 : Math.min(100, Math.round((Math.min(cur, badge.target) / badge.target) * 100));
                    const rStyle = RARITY_STYLES[badge.rarity] || RARITY_STYLES.bronze;

                    const card = document.createElement("button");
                    card.type = "button";
                    card.className = isUnl
                        ? "bg-gradient-to-r " + rStyle.glow + " border-2 " + rStyle.border + " rounded-2xl p-3 flex items-center gap-3 text-left shadow-lg transition cursor-pointer hover:scale-[1.01]"
                        : "bg-slate-900/90 border border-slate-800 hover:border-slate-600 rounded-2xl p-3 flex items-center gap-3 text-left transition cursor-pointer";

                    const medalHtml = buildSvgMedalHtml(badge.rarity, badge.svg, isUnl, isHiddenSecret, 62);
                    const displayTitle = isHiddenSecret ? "??? Geheim-Erfolg" : badge.title;
                    const displayDesc = isHiddenSecret ? "Durch besondere Aktivität freischaltbar." : badge.desc;
                    const progText = isUnl
                        ? "✨ Frei"
                        : (isHiddenSecret ? "???" : (formatNumberDe(Math.min(cur, badge.target)) + " / " + formatNumberDe(badge.target)));

                    card.innerHTML =
                        medalHtml +
                        '<div class="flex-1 min-w-0 space-y-1.5">' +
                            '<div class="flex items-center justify-between gap-2">' +
                                '<p class="text-xs sm:text-sm font-extrabold truncate ' + (isHiddenSecret ? "text-indigo-200" : "text-white") + '">' + displayTitle + "</p>" +
                                '<span class="text-[10px] font-bold shrink-0 px-2 py-0.5 rounded-full ' + (isHiddenSecret ? "bg-indigo-950 text-indigo-300 border border-indigo-500/40" : rStyle.badgeBg) + '">#' + badge.num + "</span>" +
                            "</div>" +
                            '<p class="text-[11px] text-slate-400 line-clamp-1">' + displayDesc + "</p>" +
                            '<div class="flex items-center gap-2">' +
                                '<div class="flex-1 h-2 bg-slate-950 border border-slate-700/80 rounded-full overflow-hidden">' +
                                    '<div class="h-full ' + (isUnl ? "bg-amber-400" : "bg-emerald-400") + ' rounded-full transition-all duration-300" style="width: ' + pct + '%;"></div>' +
                                "</div>" +
                                '<span class="text-[10px] font-extrabold font-mono shrink-0 ' + (isUnl ? "text-amber-300" : "text-slate-300") + '">' + progText + "</span>" +
                            "</div>" +
                        "</div>";

                    card.addEventListener("click", function () { openBadgeModal(badge.id); });
                    grid.appendChild(card);
                });
            }

            // ==================== POKÉMON SAMMELALBUM (GEN 1-3) ====================
            let pokeFilter = "all";
            const WEEKLY_BOSSES_GEN1_3 = [
                144, 145, 146, 150, 151,
                243, 244, 245, 249, 250, 251,
                377, 378, 379, 380, 381, 382, 383, 384, 385, 386
            ];

            function getPokemonSpriteUrl(id, isShiny) {
                const base = "https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon";
                return isShiny ? (base + "/shiny/" + id + ".png") : (base + "/" + id + ".png");
            }

            function rollGen1To3Pokemon(forceBossPool) {
                let pokeId;
                if (forceBossPool) {
                    pokeId = WEEKLY_BOSSES_GEN1_3[Math.floor(Math.random() * WEEKLY_BOSSES_GEN1_3.length)];
                } else {
                    do {
                        pokeId = Math.floor(Math.random() * 386) + 1;
                    } while (WEEKLY_BOSSES_GEN1_3.indexOf(pokeId) >= 0);
                }
                const isShiny = Math.floor(Math.random() * 16) === 0;
                return { id: pokeId, shiny: isShiny };
            }

            function ensureWeeklyBoss(wkKey) {
                if (!gameData.weeklyBosses || typeof gameData.weeklyBosses !== "object") {
                    gameData.weeklyBosses = {};
                }
                if (!gameData.weeklyBosses[wkKey]) {
                    const rolled = rollGen1To3Pokemon(true);
                    gameData.weeklyBosses[wkKey] = { id: rolled.id, shiny: rolled.shiny, claimed: false };
                    scheduleCloudSave();
                }
                return gameData.weeklyBosses[wkKey];
            }

            function awardRandomPokemon(sourceType, milestoneKey, forceBossPool, presetDrop) {
                if (!gameData.claimedStepMilestones) gameData.claimedStepMilestones = {};
                if (milestoneKey && gameData.claimedStepMilestones[milestoneKey]) return;
                if (milestoneKey) gameData.claimedStepMilestones[milestoneKey] = true;

                if (!Array.isArray(gameData.pokemonTrophies)) gameData.pokemonTrophies = [];

                // Smart-Roll: Bis zu 5 Versuche, ein noch nicht vorhandenes Pokémon (oder fehlendes Shiny) zu ziehen
                let drop = presetDrop || rollGen1To3Pokemon(forceBossPool);
                if (!presetDrop) {
                    for (let attempt = 0; attempt < 5; attempt++) {
                        const alreadyOwned = gameData.pokemonTrophies.some(function (t) {
                            return t.id === drop.id && (Boolean(t.shiny) || !Boolean(drop.shiny));
                        });
                        if (!alreadyOwned) break;
                        drop = rollGen1To3Pokemon(forceBossPool);
                    }
                }

                const existingIdx = gameData.pokemonTrophies.findIndex(function (t) {
                    return t.id === drop.id;
                });

                if (existingIdx >= 0) {
                    const existing = gameData.pokemonTrophies[existingIdx];
                    const nextCount = (Number(existing.count) || 1) + 1;
                    const firstDate = existing.firstDate || existing.date || getTodayIso();
                    if (drop.shiny && !existing.shiny) {
                        // Shiny überschreibt den normalen Eintrag im Pokédex
                        gameData.pokemonTrophies[existingIdx] = {
                            id: drop.id,
                            shiny: true,
                            hasNormal: true,
                            count: nextCount,
                            firstDate: firstDate,
                            source: sourceType,
                            date: getTodayIso()
                        };
                        showToast("✨ SHINY-UPGRADE! Pokémon #" + String(drop.id).padStart(3, "0") + " (" + sourceType + ")!", "success");
                        return;
                    } else {
                        existing.count = nextCount;
                        existing.firstDate = firstDate;
                        existing.date = getTodayIso();
                        gameData.xp = (Number(gameData.xp) || 0) + 50;
                        showToast("♻️ Duplikat x" + nextCount + "! Pokémon #" + String(drop.id).padStart(3, "0") + " (" + sourceType + ") • +50 XP!", "info");
                        return;
                    }
                }

                gameData.pokemonTrophies.unshift({
                    id: drop.id,
                    shiny: drop.shiny,
                    hasNormal: !drop.shiny,
                    count: 1,
                    firstDate: getTodayIso(),
                    source: sourceType,
                    date: getTodayIso()
                });

                showToast((drop.shiny ? "✨ SHINY " : "🎉 ") + "Pokémon #" + String(drop.id).padStart(3, "0") + " gefangen (" + sourceType + ")!", "success");
            }

            function processStepRewards(dateStr, oldSteps, newSteps) {
                const delta = Math.max(0, newSteps - oldSteps);
                if (delta > 0) {
                    gameData.eggStepsProgress = (gameData.eggStepsProgress || 0) + delta;
                    while (gameData.eggStepsProgress >= 15000) {
                        gameData.eggStepsProgress -= 15000;
                        awardRandomPokemon("15k-Ei", null, false);
                    }
                    gameData.boosterStepMilestoneTracker = (gameData.boosterStepMilestoneTracker || 0) + delta;
                    while (gameData.boosterStepMilestoneTracker >= 50000) {
                        gameData.boosterStepMilestoneTracker -= 50000;
                        grantBooster(1, "50.000-Schritte-Meilenstein");
                        grantMetPack(1, "50.000-Schritte-Meilenstein");
                        grantAmiiboPack(1, "50.000-Schritte-Meilenstein");
                    }
                }

                if (newSteps >= 5000) awardRandomPokemon("5k-Basis", dateStr + "_5k", false);
                if (newSteps >= 8000) awardRandomPokemon("8k-Ziel", dateStr + "_8k", false);
                if (newSteps >= 11000) awardRandomPokemon("11k-Gold", dateStr + "_11k", false);

                const wk = getIsoWeekKey(dateStr);
                const bossInfo = ensureWeeklyBoss(wk);
                const wStats = getWeeklyStats();
                if (wStats.weekSteps >= 56000 && !bossInfo.claimed) {
                    bossInfo.claimed = true;
                    awardRandomPokemon("Wochen-Boss", wk + "_boss", true, { id: bossInfo.id, shiny: bossInfo.shiny });
                }
            }

            const POKEMON_NAMES_DE = ["Bisasam", "Bisaknosp", "Bisaflor", "Glumanda", "Glutexo", "Glurak", "Schiggy", "Schillok", "Turtok", "Raupy", "Safcon", "Smettbo", "Hornliu", "Kokuna", "Bibor", "Taubsi", "Tauboga", "Tauboss", "Rattfratz", "Rattikarl", "Habitak", "Ibitak", "Rettan", "Arbok", "Pikachu", "Raichu", "Sandan", "Sandamer", "Nidoran♀", "Nidorina", "Nidoqueen", "Nidoran♂", "Nidorino", "Nidoking", "Piepi", "Pixi", "Vulpix", "Vulnona", "Pummeluff", "Knuddeluff", "Zubat", "Golbat", "Myrapla", "Duflor", "Giflor", "Paras", "Parasek", "Bluzuk", "Omot", "Digda", "Digdri", "Mauzi", "Snobilikat", "Enton", "Entoron", "Menki", "Rasaff", "Fukano", "Arkani", "Quapsel", "Quaputzi", "Quappo", "Abra", "Kadabra", "Simsala", "Machollo", "Maschock", "Machomei", "Knofensa", "Ultrigaria", "Sarzenia", "Tentacha", "Tentoxa", "Kleinstein", "Georok", "Geowaz", "Ponita", "Gallopa", "Flegmon", "Lahmus", "Magnetilo", "Magneton", "Porenta", "Dodu", "Dodri", "Jurob", "Jugong", "Sleima", "Sleimok", "Muschas", "Austos", "Nebulak", "Alpollo", "Gengar", "Onix", "Traumato", "Hypno", "Krabby", "Kingler", "Voltobal", "Lektrobal", "Owei", "Kokowei", "Tragosso", "Knogga", "Kicklee", "Nockchan", "Schlurp", "Smogon", "Smogmog", "Rihorn", "Rizeros", "Chaneira", "Tangela", "Kangama", "Seeper", "Seemon", "Goldini", "Golking", "Sterndu", "Starmie", "Pantimos", "Sichlor", "Rossana", "Elektek", "Magmar", "Pinsir", "Tauros", "Karpador", "Garados", "Lapras", "Ditto", "Evoli", "Aquana", "Blitza", "Flamara", "Porygon", "Amonitas", "Amoroso", "Kabuto", "Kabutops", "Aerodactyl", "Relaxo", "Arktos", "Zapdos", "Lavados", "Dratini", "Dragonir", "Dragoran", "Mewtu", "Mew", "Endivie", "Lorblatt", "Meganie", "Feurigel", "Igelavar", "Tornupto", "Karnimani", "Tyracroc", "Impergator", "Wiesor", "Wiesenior", "Hoothoot", "Noctuh", "Ledyba", "Ledian", "Webarak", "Ariados", "Iksbat", "Lampi", "Lanturn", "Pichu", "Pii", "Fluffeluff", "Togepi", "Togetic", "Natu", "Xatu", "Voltilamm", "Waaty", "Ampharos", "Blubella", "Marill", "Azumarill", "Mogelbaum", "Quaxo", "Hoppspross", "Hubelupf", "Papungha", "Griffel", "Sonnkern", "Sonnflora", "Yanma", "Felino", "Morlord", "Psiana", "Nachtara", "Kramurx", "Laschoking", "Traunfugil", "Icognito", "Woingenau", "Girafarig", "Tannza", "Forstellka", "Dummisel", "Skorgla", "Stahlos", "Snubbull", "Granbull", "Baldorfish", "Scherox", "Pottrott", "Skaraborn", "Sniebel", "Teddiursa", "Ursaring", "Schneckmag", "Magcargo", "Quiekel", "Keifel", "Corasonn", "Remoraid", "Octillery", "Botogel", "Mantax", "Panzaeron", "Hunduster", "Hundemon", "Seedraking", "Phanpy", "Donphan", "Porygon2", "Damhirplex", "Farbeagle", "Rabauz", "Kapoera", "Kussilla", "Elekid", "Magby", "Miltank", "Heiteira", "Raikou", "Entei", "Suicune", "Larvitar", "Pupitar", "Despotar", "Lugia", "Ho-Oh", "Celebi", "Geckarbor", "Reptain", "Gewaldro", "Flemmli", "Jungglut", "Lohgock", "Hydropi", "Moorabbel", "Sumpex", "Fiffyen", "Magnayen", "Zigzachs", "Geradaks", "Waumpel", "Schaloko", "Papinella", "Panekon", "Pudox", "Loturzel", "Lombrero", "Kappalores", "Samurzel", "Blanas", "Tengulist", "Schwalbini", "Schwalboss", "Wingull", "Pelipper", "Trasla", "Kirlia", "Guardevoir", "Gehweiher", "Maskeregen", "Knilz", "Kapilz", "Bummelz", "Muntier", "Letarking", "Nincada", "Ninjask", "Ninjatom", "Flurmel", "Krakeelo", "Krawumms", "Makuhita", "Hariyama", "Azurill", "Nasgnet", "Eneco", "Enekoro", "Zobiris", "Flunkifer", "Stollunior", "Stollrak", "Stolloss", "Meditie", "Meditalis", "Frizelbliz", "Voltenso", "Plusle", "Minun", "Volbeat", "Illumise", "Roselia", "Schluppuck", "Schlukwech", "Kanivanha", "Tohaido", "Wailmer", "Wailord", "Camaub", "Camerupt", "Qurtel", "Spoink", "Groink", "Pandir", "Knacklion", "Vibrava", "Libelldra", "Tuska", "Noktuska", "Wablu", "Altaria", "Sengo", "Vipitis", "Lunastein", "Sonnfel", "Schmerbe", "Welsar", "Krebscorps", "Krebutack", "Puppance", "Lepumentas", "Liliep", "Wielie", "Anorith", "Armaldo", "Barschwa", "Milotic", "Formeo", "Kecleon", "Shuppet", "Banette", "Zwirrlicht", "Zwirrklop", "Tropius", "Palimpalim", "Absol", "Isso", "Schneppke", "Firnontor", "Seemops", "Seejong", "Walraisa", "Perlu", "Aalabyss", "Saganabyss", "Relicanth", "Liebiskus", "Kindwurm", "Draschel", "Brutalanda", "Tanhel", "Metang", "Metagross", "Regirock", "Regice", "Registeel", "Latias", "Latios", "Kyogre", "Groudon", "Rayquaza", "Jirachi", "Deoxys"];

            function getPokemonNameDe(id) {
                const idx = Number(id) - 1;
                if (idx >= 0 && idx < POKEMON_NAMES_DE.length) {
                    return POKEMON_NAMES_DE[idx];
                }
                return "#" + String(id).padStart(3, "0");
            }

            let pokeGenFilter = "all";
            let pokeSearchQuery = "";
            let pokeTypeFilterVal = "all";
            let pokeBinderMode = false;
            let pokeBinderPage = 1;
            const pokeCardViewShiny = {};

            const POKE_TYPE_META = {
                grass:    { color: "#22c55e", icon: "🌿", label: "Pflanze" },
                fire:     { color: "#ef4444", icon: "🔥", label: "Feuer" },
                water:    { color: "#3b82f6", icon: "💧", label: "Wasser" },
                electric: { color: "#eab308", icon: "⚡", label: "Elektro" },
                psychic:  { color: "#ec4899", icon: "🔮", label: "Psycho" },
                fighting: { color: "#f97316", icon: "🥊", label: "Kampf" },
                dark:     { color: "#475569", icon: "🌑", label: "Unlicht" },
                dragon:   { color: "#6366f1", icon: "🐉", label: "Drache" },
                steel:    { color: "#94a3b8", icon: "⚙️", label: "Stahl" },
                fairy:    { color: "#f472b6", icon: "🧚", label: "Fee" },
                normal:   { color: "#94a3b8", icon: "⚪", label: "Normal" },
                bug:      { color: "#84cc16", icon: "🐛", label: "Käfer" },
                poison:   { color: "#a855f7", icon: "☠️", label: "Gift" },
                ground:   { color: "#d97706", icon: "⛰️", label: "Boden" },
                rock:     { color: "#a8a29e", icon: "🪨", label: "Gestein" },
                ghost:    { color: "#7c3aed", icon: "👻", label: "Geist" },
                ice:      { color: "#06b6d4", icon: "❄️", label: "Eis" },
                flying:   { color: "#38bdf8", icon: "🕊️", label: "Flug" }
            };

            const POKE_TYPES_CACHE = {};
            function getPokemonTypes(id) {
                if (POKE_TYPES_CACHE[id]) return POKE_TYPES_CACHE[id];
                const n = Number(id);
                // Kompakter Offline-Typ-Mapper für Gen 1-3 (Basis)
                if ([1,2,3].indexOf(n) >= 0) return ["grass", "poison"];
                if ([4,5].indexOf(n) >= 0) return ["fire"];
                if (n === 6) return ["fire", "flying"];
                if ([7,8,9].indexOf(n) >= 0) return ["water"];
                if ([10,11].indexOf(n) >= 0) return ["bug"];
                if (n === 12) return ["bug", "flying"];
                if ([13,14,15].indexOf(n) >= 0) return ["bug", "poison"];
                if ([16,17,18,21,22,83,84,85].indexOf(n) >= 0) return ["normal", "flying"];
                if ([25,26,100,101,125,135,145,172,179,180,181,239,243,309,310,311,312].indexOf(n) >= 0) return ["electric"];
                if ([37,38,58,59,77,78,126,136,146,155,156,157,218,219,228,229,240,244,250,255,256,257,322,323,324].indexOf(n) >= 0) return ["fire"];
                if ([63,64,65,96,97,122,124,150,151,196,201,202,249,251,280,281,282,325,326,358,380,381,385,386].indexOf(n) >= 0) return ["psychic"];
                if ([92,93,94,200,353,354,355,356].indexOf(n) >= 0) return ["ghost"];
                if ([147,148,149,334,371,372,373,384].indexOf(n) >= 0) return ["dragon", "flying"];
                if ([144,361,362,363,364,365,378].indexOf(n) >= 0) return ["ice"];
                if ([66,67,68,106,107,236,237,296,297,307,308].indexOf(n) >= 0) return ["fighting"];
                if ([74,75,76,95,111,112,138,139,140,141,142,246,247,248,304,305,306,345,346,347,348,377].indexOf(n) >= 0) return ["rock"];
                if ([27,28,50,51,104,105,231,232,328,329,330,383].indexOf(n) >= 0) return ["ground"];
                if ([43,44,45,69,70,71,102,103,114,152,153,154,182,187,188,189,191,192,252,253,254,270,271,272,273,274,275,285,286,315,331,332,357].indexOf(n) >= 0) return ["grass"];
                if ([54,55,60,61,62,72,73,79,80,86,87,90,91,98,99,116,117,118,119,120,121,129,130,131,134,158,159,160,170,171,183,184,186,194,195,199,211,222,223,224,226,230,245,258,259,260,278,279,283,318,319,320,321,339,340,341,342,349,350,366,367,368,369,370,382].indexOf(n) >= 0) return ["water"];
                if ([197,198,215,261,262,302,359].indexOf(n) >= 0) return ["dark"];
                if ([208,227,303,374,375,376,379].indexOf(n) >= 0) return ["steel"];
                if ([35,36,39,40,173,174,175,176,209,210].indexOf(n) >= 0) return ["fairy"];
                return ["normal"];
            }

            async function fetchPokemonTypesFromApi(id) {
                if (POKE_TYPES_CACHE[id]) return POKE_TYPES_CACHE[id];
                try {
                    const res = await fetch("https://pokeapi.co/api/v2/pokemon/" + id);
                    if (!res.ok) return getPokemonTypes(id);
                    const data = await res.json();
                    const types = (data.types || []).map(function (t) { return t.type.name; });
                    if (types.length) POKE_TYPES_CACHE[id] = types;
                    return types;
                } catch (e) {
                    return getPokemonTypes(id);
                }
            }

            function getCardFrameBackground(types, isShiny, isCaught) {
                if (!isCaught) return "#1e293b";
                if (isShiny) return "linear-gradient(135deg, #facc15, #f59e0b, #38bdf8, #e879f9, #facc15)";
                const c1 = (POKE_TYPE_META[types[0]] || POKE_TYPE_META.normal).color;
                if (types.length >= 2) {
                    const c2 = (POKE_TYPE_META[types[1]] || POKE_TYPE_META.normal).color;
                    return "linear-gradient(135deg, " + c1 + ", " + c2 + ")";
                }
                return c1;
            }

            function getGenRange(gen) {
                if (gen === "1") return [1, 151];
                if (gen === "2") return [152, 251];
                if (gen === "3") return [252, 386];
                return [1, 386];
            }

            function renderPokedex() {
                const trophies = Array.isArray(gameData.pokemonTrophies) ? gameData.pokemonTrophies : [];
                const caughtMap = {};
                let shinyTotal = 0;
                trophies.forEach(function (t) {
                    if (!caughtMap[t.id] || (t.shiny && !caughtMap[t.id].shiny)) {
                        caughtMap[t.id] = t;
                    }
                    if (t.shiny) shinyTotal += 1;
                });

                const genCounts = {
                    all: { c: 0, s: 0, t: 386 },
                    "1": { c: 0, s: 0, t: 151 },
                    "2": { c: 0, s: 0, t: 100 },
                    "3": { c: 0, s: 0, t: 135 }
                };
                for (let id = 1; id <= 386; id++) {
                    const entry = caughtMap[id];
                    if (!entry) continue;
                    genCounts.all.c += 1;
                    if (entry.shiny) genCounts.all.s += 1;
                    const g = id <= 151 ? "1" : (id <= 251 ? "2" : "3");
                    genCounts[g].c += 1;
                    if (entry.shiny) genCounts[g].s += 1;
                }

                if (byId("pokedexCounter")) {
                    byId("pokedexCounter").textContent = genCounts.all.c + " / 386 gefangen • ✨ " + shinyTotal;
                }

                document.querySelectorAll(".poke-gen-btn").forEach(function (btn) {
                    const g = btn.getAttribute("data-poke-gen");
                    const gc = genCounts[g];
                    const nameMap = { all: "Alle", "1": "Gen 1 Kanto", "2": "Gen 2 Johto", "3": "Gen 3 Hoenn" };
                    btn.textContent = nameMap[g] + " (" + gc.c + "/" + gc.t + " ✨" + gc.s + ")";
                    if (g === pokeGenFilter) {
                        btn.className = "poke-gen-btn px-2.5 py-2 rounded-xl text-[11px] font-extrabold bg-cyan-500 text-slate-950 transition cursor-pointer";
                    } else {
                        btn.className = "poke-gen-btn px-2.5 py-2 rounded-xl text-[11px] font-bold bg-slate-950 text-slate-200 border border-slate-700 hover:border-slate-500 transition cursor-pointer";
                    }
                });

                // Meilenstein-Highlight
                const activeGc = genCounts[pokeGenFilter] || genCounts.all;
                const missingInGen = Math.max(0, activeGc.t - activeGc.c);
                const genLabel = pokeGenFilter === "1" ? "Kanto-Dex" : (pokeGenFilter === "2" ? "Johto-Dex" : (pokeGenFilter === "3" ? "Hoenn-Dex" : "Gen 1–3 Dex"));
                if (byId("dexMilestoneText")) {
                    byId("dexMilestoneText").textContent = missingInGen === 0
                        ? ("🎉 " + genLabel + " vollständig! (" + activeGc.c + "/" + activeGc.t + ")")
                        : ("Noch " + missingInGen + " Pokémon bis zum vollständigen " + genLabel);
                }
                if (byId("dexMilestoneBar")) {
                    byId("dexMilestoneBar").style.width = Math.round((activeGc.c / activeGc.t) * 100) + "%";
                }

                const grid = byId("pokedexGrid");
                const pagination = byId("pokedexPagination");
                if (!grid) return;
                grid.innerHTML = "";
                if (pagination) {
                    pagination.innerHTML = "";
                    pagination.classList.add("hidden");
                }

                const [minId, maxId] = getGenRange(pokeGenFilter);
                const todayIso = getTodayIso();
                const q = String(pokeSearchQuery || "").trim().toLowerCase();
                const allIds = [];
                for (let id = minId; id <= maxId; id++) {
                    const caught = caughtMap[id] || null;
                    const isBoss = WEEKLY_BOSSES_GEN1_3.indexOf(id) >= 0;
                    const isNew = Boolean(caught && caught.date === todayIso);
                    if (pokeFilter === "caught" && !caught) continue;
                    if (pokeFilter === "missing" && caught) continue;
                    if (pokeFilter === "new" && !isNew) continue;
                    if (pokeFilter === "shiny" && (!caught || !caught.shiny)) continue;
                    if (pokeFilter === "boss" && !isBoss) continue;

                    const nameStr = getPokemonNameDe(id);
                    const numStr = String(id).padStart(3, "0");
                    if (q && nameStr.toLowerCase().indexOf(q) < 0 && numStr.indexOf(q.replace("#", "")) < 0) continue;

                    const types = getPokemonTypes(id);
                    if (pokeTypeFilterVal !== "all" && types.indexOf(pokeTypeFilterVal) < 0) continue;

                    allIds.push(id);
                }

                if (allIds.length === 0) {
                    grid.innerHTML = '<p class="col-span-full text-xs text-slate-500 text-center py-8">Keine Pokémon in dieser Auswahl gefunden.</p>';
                    return;
                }

                let pageIds = allIds;
                if (pokeBinderMode) {
                    const perPage = 9;
                    const totalPages = Math.max(1, Math.ceil(allIds.length / perPage));
                    if (pokeBinderPage > totalPages) pokeBinderPage = totalPages;
                    if (pokeBinderPage < 1) pokeBinderPage = 1;
                    const start = (pokeBinderPage - 1) * perPage;
                    pageIds = allIds.slice(start, start + perPage);
                    grid.className = "grid grid-cols-3 gap-2.5 sm:gap-3.5 max-w-2xl mx-auto";

                    if (pagination && totalPages > 1) {
                        pagination.classList.remove("hidden");
                        const prevB = document.createElement("button");
                        prevB.type = "button";
                        prevB.textContent = "‹ Seite zurück";
                        prevB.disabled = pokeBinderPage === 1;
                        prevB.className = pokeBinderPage === 1
                            ? "px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-800 text-slate-600 text-xs font-bold cursor-not-allowed"
                            : "px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-700 hover:border-amber-400 text-slate-200 text-xs font-bold cursor-pointer";
                        prevB.addEventListener("click", function () {
                            if (pokeBinderPage > 1) { pokeBinderPage -= 1; renderPokedex(); }
                        });
                        const pageInfo = document.createElement("span");
                        pageInfo.className = "px-3 py-1.5 rounded-xl bg-slate-950 border border-slate-800 text-xs font-extrabold text-amber-300";
                        pageInfo.textContent = "Blatt " + pokeBinderPage + " / " + totalPages;
                        const nextB = document.createElement("button");
                        nextB.type = "button";
                        nextB.textContent = "Nächstes Blatt ›";
                        nextB.disabled = pokeBinderPage === totalPages;
                        nextB.className = pokeBinderPage === totalPages
                            ? "px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-800 text-slate-600 text-xs font-bold cursor-not-allowed"
                            : "px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-700 hover:border-amber-400 text-slate-200 text-xs font-bold cursor-pointer";
                        nextB.addEventListener("click", function () {
                            if (pokeBinderPage < totalPages) { pokeBinderPage += 1; renderPokedex(); }
                        });
                        pagination.appendChild(prevB);
                        pagination.appendChild(pageInfo);
                        pagination.appendChild(nextB);
                    }
                } else {
                    grid.className = "grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3";
                }

                pageIds.forEach(function (id) {
                    const caught = caughtMap[id] || null;
                    const hasShiny = Boolean(caught && caught.shiny);
                    const showShiny = hasShiny && (pokeCardViewShiny[id] !== false);
                    const types = getPokemonTypes(id);
                    const isBoss = WEEKLY_BOSSES_GEN1_3.indexOf(id) >= 0;
                    const isNew = Boolean(caught && caught.date === todayIso);
                    const spriteUrl = getPokemonSpriteUrl(id, showShiny);
                    const numStr = "#" + String(id).padStart(3, "0");
                    const nameStr = getPokemonNameDe(id);
                    const catchCount = caught ? (Number(caught.count) || 1) : 0;
                    const firstDateStr = caught && (caught.firstDate || caught.date) ? formatDeDate(caught.firstDate || caught.date) : "";

                    const card = document.createElement("div");
                    card.className = "dex-card " + (!caught ? "dex-card-uncaught" : (showShiny ? "dex-card-shiny cursor-pointer" : "cursor-pointer"));
                    card.style.background = getCardFrameBackground(types, showShiny, Boolean(caught));

                    const typeIconsHtml = types.map(function (t) {
                        const meta = POKE_TYPE_META[t] || POKE_TYPE_META.normal;
                        return '<span title="' + meta.label + '" class="text-[11px] leading-none">' + meta.icon + "</span>";
                    }).join("");

                    const imgClass = caught
                        ? "w-20 h-20 sm:w-24 sm:h-24 object-contain drop-shadow-md"
                        : "w-20 h-20 sm:w-24 sm:h-24 object-contain brightness-0 invert opacity-20";

                    card.innerHTML =
                        '<div class="dex-card-inner">' +
                            (showShiny ? '<div class="absolute inset-0 dex-card-holo z-10"></div>' : "") +
                            // Kopfzeile
                            '<div class="relative z-20 flex items-center justify-between gap-1">' +
                                '<span class="text-[10px] font-extrabold truncate ' + (caught ? "text-white" : "text-slate-500") + '">' + numStr + " " + nameStr + "</span>" +
                                '<span class="flex items-center gap-0.5 shrink-0">' + typeIconsHtml + (showShiny ? '<span class="text-[11px] ml-0.5">✨</span>' : (isBoss ? '<span class="text-[10px] ml-0.5">⚔️</span>' : "")) + "</span>" +
                            "</div>" +
                            // Bildfenster
                            '<div class="relative z-20 flex-1 my-1 rounded-lg bg-slate-900/90 border border-slate-800/90 flex items-center justify-center overflow-hidden min-h-0">' +
                                (isNew ? '<span class="absolute top-1 left-1 px-1 py-0.5 rounded bg-cyan-400 text-slate-950 text-[8px] font-extrabold uppercase z-30">NEU</span>' : "") +
                                '<img src="' + spriteUrl + '" alt="' + nameStr + '" class="' + imgClass + '" style="image-rendering: pixelated;" loading="lazy">' +
                            "</div>" +
                            // Fußzeile (Kompakt-Stats)
                            '<div class="relative z-20 flex items-center justify-between gap-1 text-[9px]">' +
                                (caught
                                    ? ('<span class="font-bold text-emerald-300">x' + catchCount + '</span>' +
                                       '<span class="text-slate-400 truncate">' + firstDateStr + '</span>')
                                    : '<span class="text-slate-600 mx-auto">Nicht gefangen</span>') +
                            "</div>" +
                        "</div>";

                    if (caught) {
                        if (hasShiny) {
                            const toggleBtn = document.createElement("button");
                            toggleBtn.type = "button";
                            toggleBtn.title = "Zwischen Normal & Shiny wechseln";
                            toggleBtn.className = "absolute top-7 right-2 z-30 w-6 h-6 rounded-full bg-slate-950/90 border border-amber-400/70 text-[10px] flex items-center justify-center cursor-pointer hover:scale-110 transition";
                            toggleBtn.textContent = showShiny ? "✨" : "○";
                            toggleBtn.addEventListener("click", function (e) {
                                e.stopPropagation();
                                pokeCardViewShiny[id] = !showShiny;
                                renderPokedex();
                            });
                            card.appendChild(toggleBtn);
                        }
                        card.addEventListener("click", function () {
                            openPokeZoom(id);
                        });
                    }
                    grid.appendChild(card);
                });
            }

            // ==================== RENDER ALL VIEWS ====================
            function renderTabs() {
                document.querySelectorAll(".tab-btn").forEach(function (btn) {
                    const t = btn.getAttribute("data-tab");
                    if (t === activeTab) {
                        btn.className = "tab-btn min-h-[44px] px-1.5 py-1.5 rounded-xl text-[11px] font-extrabold bg-emerald-500 text-slate-950 flex flex-col items-center justify-center gap-0.5 shadow transition cursor-pointer";
                    } else {
                        btn.className = "tab-btn min-h-[44px] px-1.5 py-1.5 rounded-xl text-[11px] font-bold bg-slate-950/90 text-slate-300 hover:text-white border border-slate-800/80 flex flex-col items-center justify-center gap-0.5 transition cursor-pointer";
                    }
                });

                document.querySelectorAll(".tab-panel").forEach(function (panel) {
                    if (panel.id === "panel-" + activeTab) {
                        panel.classList.remove("hidden");
                    } else {
                        panel.classList.add("hidden");
                    }
                });
            }

            let tcgCardPoolCache = null;
            let cardRarityFilter = "all";
            let cardSortByDex = false;
            let cardSearchQuery = "";
            let cardTopPullsOnly = false;
            let cardDuplicatesOnly = false;
            let activeDexSubTab = "dex";
            let cardsCurrentPage = 1;
            let cardBinderMode = false;
            const CARDS_PER_PAGE = 24;
            const CARDS_BINDER_PER_PAGE = 9;

            function grantBooster(amount, reason) {
                const add = Math.max(1, Number(amount) || 1);
                gameData.unopenedBoosters = (Number(gameData.unopenedBoosters) || 0) + add;
                updateBoosterCountersUI();
                if (reason) {
                    showToast("🎴 +" + add + " Booster-Pack (" + reason + ")!", "success");
                }
            }

            function checkLevelUpBoosters() {
                const info = getLevelFromXp(gameData.xp || 0);
                const prevLvl = Math.max(1, Number(gameData.lastTrackedLevel) || 1);
                const prevOver = Math.max(0, Number(gameData.lastOverflowCount) || 0);
                if (info.level > prevLvl) {
                    const diff = info.level - prevLvl;
                    let milestoneBonuses = 0;
                    for (let lvl = prevLvl + 1; lvl <= info.level; lvl++) {
                        if (lvl % 5 === 0) {
                            milestoneBonuses += 1;
                        }
                    }
                    gameData.lastTrackedLevel = info.level;
                    grantBooster(diff, "Level " + info.level);
                    if (milestoneBonuses > 0) {
                        grantMetPack(milestoneBonuses, "Level-Meilenstein");
                        grantAmiiboPack(milestoneBonuses, "Level-Meilenstein");
                        showToast("🎉 Level-Meilenstein! +" + milestoneBonuses + " Schatzkammer-Pack & +" + milestoneBonuses + " Amiibo-Pack!", "success");
                    }
                }
                if (info.overflowCount > prevOver) {
                    const diffO = info.overflowCount - prevOver;
                    gameData.lastOverflowCount = info.overflowCount;
                    grantBooster(diffO, "Überlauf-XP");
                }
            }

            function updateBoosterCountersUI() {
                const count = Number(gameData.unopenedBoosters) || 0;
                if (byId("headerBoosterCount")) byId("headerBoosterCount").textContent = String(count);
                if (byId("albumBoosterCount")) byId("albumBoosterCount").textContent = String(count);
                if (byId("boosterRemainingText")) byId("boosterRemainingText").textContent = "Verbleibend: " + count + " Packs";
                const btn = byId("drawBoosterPackBtn");
                if (btn) {
                    btn.disabled = count <= 0;
                    btn.className = count > 0
                        ? "px-4 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-extrabold text-xs transition cursor-pointer"
                        : "px-4 py-2.5 rounded-xl bg-slate-800 text-slate-500 font-extrabold text-xs cursor-not-allowed";
                }
            }

            async function loadTcgPoolIfNeeded() {
                if (tcgCardPoolCache && tcgCardPoolCache.length > 0) return tcgCardPoolCache;
                const statusEl = byId("boosterModalStatus");
                if (statusEl) statusEl.textContent = "Lade Full-Art-Pool (IR, SIR, UR, SEC, HR, SR, SUR) von TCGdex...";

                const baseUrl = "https://api.tcgdex.net/v2/en";
                const fetchRarity = async function (rarityName) {
                    try {
                        const r = await fetch(baseUrl + "/cards?rarity=" + encodeURIComponent(rarityName));
                        if (!r.ok) return [];
                        const d = await r.json();
                        return Array.isArray(d) ? d : [];
                    } catch (e) {
                        return [];
                    }
                };

                const [irData, sirData, urData, secData, hrData, srData, surData] = await Promise.all([
                    fetchRarity("Illustration Rare"),
                    fetchRarity("Special Illustration Rare"),
                    fetchRarity("Ultra Rare"),
                    fetchRarity("Secret Rare"),
                    fetchRarity("Hyper Rare"),
                    fetchRarity("Shiny Rare"),
                    fetchRarity("Shiny Ultra Rare")
                ]);

                if (!irData.length && !sirData.length && !urData.length) throw new Error("TCGdex API Fehler");

                const normalize = function (list, rarityLabel) {
                    return (Array.isArray(list) ? list : [])
                        .filter(function (c) { return c && c.id && c.image; })
                        .map(function (c) {
                            return {
                                id: c.id,
                                name: c.name,
                                rarity: rarityLabel,
                                set: { name: String(c.id).split("-")[0].toUpperCase() },
                                images: {
                                    small: c.image + "/low.webp",
                                    large: c.image + "/high.webp"
                                },
                                nationalPokedexNumbers: []
                            };
                        });
                };

                tcgCardPoolCache = normalize(irData, "Illustration Rare")
                    .concat(normalize(sirData, "Special Illustration Rare"))
                    .concat(normalize(urData, "Ultra Rare"))
                    .concat(normalize(secData, "Secret Rare"))
                    .concat(normalize(hrData, "Hyper Rare"))
                    .concat(normalize(srData, "Shiny Rare"))
                    .concat(normalize(surData, "Shiny Ultra Rare"));
                return tcgCardPoolCache;
            }

            async function enrichCardDetails(card) {
                if (!card || !card.id) return card;
                try {
                    const res = await fetch("https://api.tcgdex.net/v2/en/cards/" + encodeURIComponent(card.id));
                    if (!res.ok) return card;
                    const detail = await res.json();
                    if (detail && detail.set && detail.set.name) {
                        card.set = { name: detail.set.name };
                    }
                    if (detail && Array.isArray(detail.dexId) && detail.dexId.length > 0) {
                        card.nationalPokedexNumbers = detail.dexId;
                    }
                } catch (e) {}
                return card;
            }

            async function openAndDrawBoosterPack() {
                if ((Number(gameData.unopenedBoosters) || 0) <= 0) {
                    showToast("Kein Booster-Pack verfügbar.", "info");
                    return;
                }
                const stage = byId("boosterCardsStage");
                const statusEl = byId("boosterModalStatus");
                const drawBtn = byId("drawBoosterPackBtn");
                if (drawBtn) drawBtn.disabled = true;

                try {
                    const pool = await loadTcgPoolIfNeeded();
                    if (!pool || pool.length === 0) throw new Error("Keine Karten geladen");

                    const irPool = pool.filter(function (c) { return c.rarity === "Illustration Rare"; });
                    const sirPool = pool.filter(function (c) { return c.rarity === "Special Illustration Rare"; });
                    const urPool = pool.filter(function (c) { return c.rarity === "Ultra Rare"; });
                    const secPool = pool.filter(function (c) { return c.rarity === "Secret Rare"; });
                    const hrPool = pool.filter(function (c) { return c.rarity === "Hyper Rare"; });
                    const srPool = pool.filter(function (c) { return c.rarity === "Shiny Rare"; });
                    const surPool = pool.filter(function (c) { return c.rarity === "Shiny Ultra Rare"; });

                    const rawDrawn = [];
                    for (let i = 0; i < 3; i++) {
                        const r = Math.random();
let sourcePool = irPool.length > 0 ? irPool : pool;
if (r < 0.01 && surPool.length > 0) {
    sourcePool = surPool;
} else if (r < 0.04 && hrPool.length > 0) {
    sourcePool = hrPool;
} else if (r < 0.09 && secPool.length > 0) {
    sourcePool = secPool;
} else if (r < 0.22 && srPool.length > 0) {
    sourcePool = srPool;
} else if (r < 0.42 && urPool.length > 0) {
    sourcePool = urPool;
} else if (r < 0.46 && sirPool.length > 0) {
    sourcePool = sirPool;
}
                        const pick = Object.assign({}, sourcePool[Math.floor(Math.random() * sourcePool.length)]);
                        rawDrawn.push(pick);
                    }
                    const drawn = await Promise.all(rawDrawn.map(enrichCardDetails));

                    gameData.unopenedBoosters = Math.max(0, (Number(gameData.unopenedBoosters) || 0) - 1);
                    if (!Array.isArray(gameData.tcgCards)) gameData.tcgCards = [];

                    let dupXp = 0;
                    drawn.forEach(function (card) {
                        const existing = gameData.tcgCards.find(function (c) { return c.id === card.id; });
                        if (existing) {
                            existing.count = (existing.count || 1) + 1;
                            dupXp += 25;
                            gameData.duplicateDust = (Number(gameData.duplicateDust) || 0) + 10;
                        } else {
                            gameData.tcgCards.unshift({
                                id: card.id,
                                name: card.name,
                                setName: (card.set && card.set.name) ? card.set.name : "TCG",
                                rarity: card.rarity || "Illustration Rare",
                                image: (card.images && (card.images.small || card.images.large)) ? (card.images.small || card.images.large) : "",
                                imageLarge: (card.images && (card.images.large || card.images.small)) ? (card.images.large || card.images.small) : "",
                                dexNum: (Array.isArray(card.nationalPokedexNumbers) && card.nationalPokedexNumbers.length > 0) ? Number(card.nationalPokedexNumbers[0]) : 9999,
                                count: 1,
                                date: getTodayIso()
                            });
                        }
                    });
                    if (dupXp > 0) gameData.xp = (Number(gameData.xp) || 0) + dupXp;

                    if (stage) {
                        stage.innerHTML = "";
                        drawn.forEach(function (card) {
                            const isSir = ["Special Illustration Rare", "Hyper Rare", "Secret Rare", "Shiny Rare", "Shiny Ultra Rare"].indexOf(card.rarity) >= 0;
                            const imgUrl = (card.images && (card.images.small || card.images.large)) ? (card.images.small || card.images.large) : "";
                            const largeUrl = (card.images && (card.images.large || card.images.small)) ? (card.images.large || card.images.small) : imgUrl;
                            const el = document.createElement("button");
                            el.type = "button";
                            el.className = "text-left rounded-2xl overflow-hidden bg-slate-950 border-2 " + (isSir ? "border-amber-400 shadow-lg shadow-amber-500/30" : "border-cyan-400/70") + " p-1.5 flex flex-col gap-1.5 relative cursor-pointer transition transform hover:scale-[1.03]";
                            el.addEventListener("click", function () {
                                openTcgCardZoom({
                                    name: card.name,
                                    setName: (card.set && card.set.name) ? card.set.name : "TCG",
                                    rarity: card.rarity || "Illustration Rare",
                                    imageLarge: largeUrl,
                                    count: 1,
                                    date: getTodayIso()
                                });
                            });
                            el.innerHTML =
                                '<div class="relative rounded-xl overflow-hidden aspect-[2.5/3.5] bg-slate-900">' +
                                    '<img src="' + imgUrl + '" alt="' + card.name + '" class="w-full h-full object-cover">' +
                                    (isSir ? '<div class="absolute inset-0 tcg-card-holo"></div>' : "") +
                                "</div>" +
                                '<p class="text-[11px] font-bold text-white truncate text-center">' + card.name + "</p>" +
                                '<p class="text-[9px] font-extrabold text-center ' + (isSir ? "text-amber-300" : "text-cyan-300") + '">' + card.rarity + "</p>";
                            stage.appendChild(el);
                        });
                    }
                    if (statusEl) {
                        statusEl.textContent = dupXp > 0
                            ? ("3 Karten gezogen! Duplikat-Bonus: +" + dupXp + " XP")
                            : "3 neue Karten zu deinem Album hinzugefügt!";
                    }

                    renderAll();
                    scheduleCloudSave();
                } catch (err) {
                    if (statusEl) statusEl.textContent = "Fehler beim Laden der Pokémon TCG API. Bitte später erneut versuchen.";
                    showToast("API konnte nicht geladen werden.", "error");
                } finally {
                    updateBoosterCountersUI();
                }
            }

            function updateCardRarityDropdownCounts(cards) {
                const sel = byId("cardRaritySelect");
                if (!sel) return;

                const counts = { all: cards.length };
                cards.forEach(function (c) {
                    const r = c.rarity || "Unknown";
                    counts[r] = (counts[r] || 0) + 1;
                });

                const labels = [
                    { value: "all", text: "Alle Seltenheiten" },
                    { value: "Illustration Rare", text: "Illustration Rare (IR)" },
                    { value: "Special Illustration Rare", text: "Special Illustration Rare (SIR)" },
                    { value: "Ultra Rare", text: "Ultra Rare (UR)" },
                    { value: "Secret Rare", text: "Secret Rare (SEC)" },
                    { value: "Hyper Rare", text: "Hyper Rare (HR • Gold)" },
                    { value: "Shiny Rare", text: "Shiny Rare (SR)" },
                    { value: "Shiny Ultra Rare", text: "Shiny Ultra Rare (SUR)" }
                ];

                const currentVal = sel.value || cardRarityFilter || "all";
                Array.from(sel.options).forEach(function (opt) {
                    const meta = labels.find(function (l) { return l.value === opt.value; });
                    if (meta) {
                        const cnt = counts[meta.value] || 0;
                        opt.textContent = meta.text + " (" + cnt + ")";
                    }
                });
                sel.value = currentVal;
            }

            function renderCardsAlbum() {
                const cards = Array.isArray(gameData.tcgCards) ? gameData.tcgCards : [];
                if (byId("cardsCounterBadge")) {
                    byId("cardsCounterBadge").textContent = cards.length + " Karten";
                }

                updateCardRarityDropdownCounts(cards);

                const grid = byId("cardsAlbumGrid");
                const pagination = byId("cardsPagination");
                if (!grid) return;
                grid.innerHTML = "";
                if (pagination) {
                    pagination.innerHTML = "";
                    pagination.classList.add("hidden");
                }
                grid.className = cardBinderMode
                    ? "grid grid-cols-3 gap-2.5 sm:gap-3.5 max-w-2xl mx-auto"
                    : "grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3";

                if (byId("tcgDustBadge")) {
                    byId("tcgDustBadge").textContent = "✨ " + (Number(gameData.duplicateDust) || 0) + " Staub";
                }
                const setCounts = {};
                cards.forEach(function (c) {
                    const sn = c.setName || "TCG";
                    setCounts[sn] = (setCounts[sn] || 0) + 1;
                });
                const setWrap = byId("tcgSetProgressWrap");
                const setList = byId("tcgSetProgressList");
                if (setWrap && setList) {
                    const topSets = Object.keys(setCounts).sort(function (a, b) { return setCounts[b] - setCounts[a]; }).slice(0, 6);
                    if (topSets.length > 0) {
                        setWrap.classList.remove("hidden");
                        setList.innerHTML = topSets.map(function (sn) {
                            return '<span class="px-2 py-0.5 rounded-lg bg-slate-950 border border-slate-800 text-[10px] font-bold text-slate-300">' + escapeHtml(sn) + ': <span class="text-amber-300">' + setCounts[sn] + '</span></span>';
                        }).join("");
                    } else {
                        setWrap.classList.add("hidden");
                    }
                }
                const visible = getVisibleTcgCards();

                if (visible.length === 0) {
                    grid.innerHTML = '<p class="col-span-full text-xs text-slate-500 text-center py-8">Noch keine Karten in dieser Kategorie. Öffne ein Booster-Pack!</p>';
                    return;
                }

                const cardsPerPage = cardBinderMode ? CARDS_BINDER_PER_PAGE : CARDS_PER_PAGE;
                const totalPages = Math.max(1, Math.ceil(visible.length / cardsPerPage));
                if (cardsCurrentPage > totalPages) cardsCurrentPage = totalPages;
                if (cardsCurrentPage < 1) cardsCurrentPage = 1;

                const startSlice = (cardsCurrentPage - 1) * cardsPerPage;
                const pageItems = visible.slice(startSlice, startSlice + cardsPerPage);

                if (cardBinderMode) {
                    grid.className = "grid grid-cols-3 gap-2.5 sm:gap-3.5 max-w-2xl mx-auto";
                } else {
                    grid.className = "grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3";
                }

                pageItems.forEach(function (c) {
                    const isSir = ["Special Illustration Rare", "Hyper Rare", "Secret Rare", "Shiny Rare", "Shiny Ultra Rare"].indexOf(c.rarity) >= 0;
                    const el = document.createElement("button");
                    el.type = "button";
                    el.className = cardBinderMode
                        ? "text-left rounded-xl overflow-hidden bg-slate-900 border " + (isSir ? "border-amber-400/80 shadow-lg shadow-amber-500/15 hover:border-amber-300" : "border-slate-700 hover:border-cyan-400/70") + " p-1 sm:p-2 flex flex-col gap-1 relative transition transform hover:scale-[1.02] cursor-pointer"
                        : "text-left rounded-2xl overflow-hidden bg-slate-900 border " + (isSir ? "border-amber-400/80 shadow-lg shadow-amber-500/15 hover:border-amber-300" : "border-slate-700 hover:border-cyan-400/70") + " p-2 flex flex-col gap-1.5 relative transition transform hover:scale-[1.02] cursor-pointer";
                    el.innerHTML =
                        '<div class="relative rounded-xl overflow-hidden aspect-[2.5/3.5] bg-slate-950 w-full">' +
                            '<img src="' + c.image + '" alt="' + c.name + '" class="w-full h-full object-cover" loading="lazy">' +
                            (isSir ? '<div class="absolute inset-0 tcg-card-holo"></div>' : "") +
                            ((c.count || 1) > 1 ? '<span class="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded-md bg-slate-950/85 border border-slate-600 text-[10px] font-extrabold text-amber-300">x' + c.count + "</span>" : "") +
                        "</div>" +
                        '<p class="text-xs font-bold text-white truncate w-full">' + c.name + "</p>" +
                        '<div class="flex items-center justify-between text-[10px] w-full">' +
                            '<span class="font-bold ' + (isSir ? "text-amber-300" : (c.rarity === "Hyper Rare" ? "text-yellow-300" : (c.rarity === "Shiny Ultra Rare" ? "text-fuchsia-300" : (c.rarity === "Shiny Rare" ? "text-pink-300" : "text-cyan-300")))) + '">' + ({ "Illustration Rare": "IR", "Special Illustration Rare": "SIR", "Ultra Rare": "UR", "Secret Rare": "SEC", "Hyper Rare": "HR", "Shiny Rare": "SR", "Shiny Ultra Rare": "SUR" }[c.rarity] || c.rarity) + "</span>" +
                            '<span class="text-slate-400 truncate max-w-[70%]">' + (c.setName || "") + "</span>" +
                        "</div>";
                    el.addEventListener("click", function () {
                        openTcgCardZoom({
                            name: c.name,
                            setName: c.setName || "",
                            rarity: c.rarity || "Illustration Rare",
                            imageLarge: c.imageLarge || c.image,
                            count: c.count || 1,
                            date: c.date || ""
                        });
                    });
                    grid.appendChild(el);
                });

                if (cardBinderMode) {
                    for (let i = pageItems.length; i < CARDS_BINDER_PER_PAGE; i++) {
                        const slot = document.createElement("div");
                        slot.className = "rounded-xl border border-slate-800/70 bg-slate-950/45 aspect-[2.5/3.5]";
                        slot.setAttribute("aria-hidden", "true");
                        grid.appendChild(slot);
                    }
                }

                if (pagination && totalPages > 1) {
                    pagination.classList.remove("hidden");

                    const prevBtn = document.createElement("button");
                    prevBtn.type = "button";
                    prevBtn.textContent = cardBinderMode ? "‹ Blatt zurück" : "‹ Zurück";
                    prevBtn.disabled = cardsCurrentPage === 1;
                    prevBtn.className = cardsCurrentPage === 1
                        ? "px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-800 text-slate-600 text-xs font-bold cursor-not-allowed"
                        : "px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-700 hover:border-amber-400 text-slate-200 text-xs font-bold cursor-pointer transition";
                    prevBtn.addEventListener("click", function () {
                        if (cardsCurrentPage > 1) {
                            cardsCurrentPage -= 1;
                            renderCardsAlbum();
                            byId("cardsSubSection").scrollIntoView({ behavior: "smooth", block: "start" });
                        }
                    });

                    const info = document.createElement("span");
                    info.className = "px-3 py-1.5 rounded-xl bg-slate-950 border border-slate-800 text-xs font-extrabold text-amber-300";
                    info.textContent = (cardBinderMode ? "Blatt " : "Seite ") + cardsCurrentPage + " / " + totalPages;

                    const nextBtn = document.createElement("button");
                    nextBtn.type = "button";
                    nextBtn.textContent = cardBinderMode ? "Nächstes Blatt ›" : "Weiter ›";
                    nextBtn.disabled = cardsCurrentPage === totalPages;
                    nextBtn.className = cardsCurrentPage === totalPages
                        ? "px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-800 text-slate-600 text-xs font-bold cursor-not-allowed"
                        : "px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-700 hover:border-amber-400 text-slate-200 text-xs font-bold cursor-pointer transition";
                    nextBtn.addEventListener("click", function () {
                        if (cardsCurrentPage < totalPages) {
                            cardsCurrentPage += 1;
                            renderCardsAlbum();
                            byId("cardsSubSection").scrollIntoView({ behavior: "smooth", block: "start" });
                        }
                    });

                    pagination.appendChild(prevBtn);
                    pagination.appendChild(info);
                    pagination.appendChild(nextBtn);
                }
            }

            function renderHeaderAndStats() {
                checkLevelUpBoosters();
                updateBoosterCountersUI();
                const lvlInfo = getLevelFromXp(gameData.xp);
                if (byId("headerLevel")) byId("headerLevel").textContent = String(lvlInfo.level);
                if (byId("headerXpText")) byId("headerXpText").textContent = lvlInfo.currentLevelXp + " / " + lvlInfo.nextLevelXp + " XP";
                if (byId("headerXpBar")) byId("headerXpBar").style.width = lvlInfo.progressPercent + "%";
                if (byId("headerStreak")) byId("headerStreak").textContent = String(gameData.streak);
                if (byId("headerAmiiboCount")) byId("headerAmiiboCount").textContent = String(Number(gameData.unopenedAmiiboPacks) || 0);

                if (byId("statTotalXp")) byId("statTotalXp").textContent = formatNumberDe(gameData.xp) + " XP • LVL " + lvlInfo.level;
                if (byId("statBestStreak")) byId("statBestStreak").textContent = (gameData.bestStreak || 0) + " Tage";
                if (byId("statMoveTriple")) byId("statMoveTriple").textContent = (gameData.totalMovementCompleted || 0) + " • " + (gameData.tripleRingsCount || 0) + "x";

                const logs = Array.isArray(gameData.stepLogs) ? gameData.stepLogs : [];
                const totalSteps = getTotalStepsSum(gameData);
                const totalKm = getTotalKmSum(gameData);
                const avgSteps = logs.length > 0 ? Math.round(totalSteps / logs.length) : 0;
                const maxSteps = getMaxDailySteps(gameData);
                const unlockedBadgesCount = BADGE_CATALOG.filter(function (b) {
                    return b.current(gameData) >= b.target || Boolean(gameData.unlockedBadgeDates && gameData.unlockedBadgeDates[b.id]);
                }).length;

                if (byId("statTotalStepsKm")) byId("statTotalStepsKm").textContent = formatNumberDe(totalSteps) + " • " + formatNumberDe(totalKm, 1) + " km";
                if (byId("statAvgMaxSteps")) byId("statAvgMaxSteps").textContent = formatNumberDe(avgSteps) + " • " + formatNumberDe(maxSteps);
                if (byId("statWpBosses")) byId("statWpBosses").textContent = getWalkingPadCount(gameData) + " • " + getBossWinsCount(gameData) + "x";
                if (byId("statDexShiny")) byId("statDexShiny").textContent = getUniquePokemonCount(gameData) + " / 386 • ✨ " + getShinyPokemonCount(gameData);
                if (byId("statTcgMet")) byId("statTcgMet").textContent = (gameData.tcgCards || []).length + " • " + (gameData.metCollection || []).length;
                if (byId("statAmiiboBadges")) byId("statAmiiboBadges").textContent = (gameData.amiiboCollection || []).length + " • " + unlockedBadgesCount + " / " + BADGE_CATALOG.length;
                if (byId("statQuestsTotal")) byId("statQuestsTotal").textContent = formatNumberDe(gameData.totalQuestsCompleted || 0);
                if (byId("statWeeklyChests")) byId("statWeeklyChests").textContent = (gameData.weeklyChestsOpened || 0) + "x";
                if (byId("statMindFamily")) byId("statMindFamily").textContent = (gameData.journalEntries || []).length + " • " + (gameData.totalVaultCount || (gameData.vaultItems || []).length) + " • " + (gameData.daughterMemories || []).length;
            }

            function renderTasksAndRings() {
                if (byId("todayDateLabel")) {
                    byId("todayDateLabel").textContent = new Date().toLocaleDateString("de-DE", { weekday: "long", day: "2-digit", month: "long" });
                }
                if (byId("tripleRingBadge")) {
                    byId("tripleRingBadge").textContent = "⭕ " + (gameData.tripleRingsCount || 0) + "x Triple-Ring";
                }

                const metrics = computeRingMetrics();
                if (byId("concentricMove")) byId("concentricMove").style.strokeDashoffset = String(314.16 - (314.16 * metrics.movement.pct) / 100);
                if (byId("concentricFocus")) byId("concentricFocus").style.strokeDashoffset = String(238.76 - (238.76 * metrics.focus.pct) / 100);
                if (byId("concentricGratitude")) byId("concentricGratitude").style.strokeDashoffset = String(163.36 - (163.36 * metrics.gratitude.pct) / 100);

                const avgPct = Math.round((metrics.movement.pct + metrics.focus.pct + metrics.gratitude.pct) / 3);
                if (byId("concentricCenterText")) byId("concentricCenterText").textContent = avgPct + "%";

                const circ = 251.33;
                if (byId("ringCircleMovement")) byId("ringCircleMovement").style.strokeDashoffset = String(circ - (circ * metrics.movement.pct) / 100);
                if (byId("ringPctMovement")) byId("ringPctMovement").textContent = metrics.movement.pct + "%";
                if (byId("ringSubMovement")) byId("ringSubMovement").textContent = metrics.movement.done >= 1 ? "Ring geschlossen" : "0/1 Aufgabe";

                if (byId("ringCircleFocus")) byId("ringCircleFocus").style.strokeDashoffset = String(circ - (circ * metrics.focus.pct) / 100);
                if (byId("ringPctFocus")) byId("ringPctFocus").textContent = metrics.focus.pct + "%";
                if (byId("ringSubFocus")) byId("ringSubFocus").textContent = metrics.focus.done >= 1 ? "Ring geschlossen" : "0/1 Aufgabe";

                if (byId("ringCircleGratitude")) byId("ringCircleGratitude").style.strokeDashoffset = String(circ - (circ * metrics.gratitude.pct) / 100);
                if (byId("ringPctGratitude")) byId("ringPctGratitude").textContent = metrics.gratitude.pct + "%";
                if (byId("ringSubGratitude")) byId("ringSubGratitude").textContent = metrics.gratitude.done >= 1 ? "Ring geschlossen" : "0/1 Aufgabe";

                document.querySelectorAll(".filter-btn").forEach(function (btn) {
                    const f = btn.getAttribute("data-filter");
                    btn.className = f === taskCategoryFilter
                        ? "filter-btn px-3 py-2 rounded-xl text-xs font-bold bg-emerald-500 text-slate-950 transition cursor-pointer"
                        : "filter-btn px-3 py-2 rounded-xl text-xs font-bold bg-slate-900 text-slate-300 border border-slate-800 transition cursor-pointer";
                });

                const container = byId("tasksListContainer");
                if (!container) return;
                container.innerHTML = "";

                const sections = [
                    { key: "morning", label: "🌅 Morgen-Aufgaben" },
                    { key: "day", label: "☀️ Tages-Fokus & Bewegung" },
                    { key: "evening", label: "🌙 Abend-Abschluss" }
                ];

                sections.forEach(function (sec) {
                    const items = gameData.quests.filter(function (q) {
                        const matchTod = (q.timeOfDay || "day") === sec.key;
                        const matchCat = taskCategoryFilter === "all" || q.category === taskCategoryFilter;
                        return matchTod && matchCat;
                    });
                    if (items.length === 0) return;

                    const secDiv = document.createElement("div");
                    secDiv.className = "space-y-2";
                    secDiv.innerHTML = '<h3 class="text-xs font-bold uppercase tracking-wider text-slate-400 px-1">' + sec.label + "</h3>";

                    items.forEach(function (q) {
                        const row = document.createElement("div");
                        row.className = q.completed
                            ? "bg-slate-900/60 border border-emerald-500/30 rounded-2xl p-3.5 flex items-center justify-between gap-3 opacity-80"
                            : "bg-slate-900 border border-slate-800 rounded-2xl p-3.5 flex items-center justify-between gap-3";

                        const left = document.createElement("button");
                        left.type = "button";
                        left.className = "flex items-center gap-3 text-left flex-1 min-w-0 cursor-pointer";
                        const catMeta = CATEGORY_META[q.category] || { label: q.category || "Allgemein", badge: "bg-slate-800 border border-slate-700 text-slate-300" };
                        left.innerHTML =
                            '<span class="w-6 h-6 rounded-lg flex items-center justify-center text-xs font-extrabold shrink-0 ' +
                            (q.completed ? "bg-emerald-500 text-slate-950" : "bg-slate-950 border border-slate-700 text-transparent") + '">✓</span>' +
                            '<div class="min-w-0 flex-1">' +
                                '<p class="text-sm font-bold truncate ' + (q.completed ? "line-through text-slate-400" : "text-white") + '">' + escapeHtml(q.title) + "</p>" +
                                '<div class="flex flex-wrap items-center gap-1.5 mt-0.5">' +
                                    '<span class="px-1.5 py-0.5 rounded-md text-[10px] font-bold ' + catMeta.badge + '">' + catMeta.label + "</span>" +
                                    '<span class="text-[11px] text-slate-400">+' + q.xp + " XP" + (q.intervalDays > 1 ? " • Alle " + q.intervalDays + " Tage" : "") + "</span>" +
                                "</div>" +
                            "</div>";
                        left.addEventListener("click", function () { toggleTask(q.id); });

                        const actions = document.createElement("div");
                        actions.className = "flex items-center gap-1 shrink-0";

                        const editBtn = document.createElement("button");
                        editBtn.type = "button";
                        editBtn.title = "Aufgabe bearbeiten";
                        editBtn.className = "text-xs text-slate-400 hover:text-emerald-300 p-1.5 cursor-pointer";
                        editBtn.textContent = "✏️";
                        editBtn.addEventListener("click", function () { openEditTaskForm(q.id); });

                        const del = document.createElement("button");
                        del.type = "button";
                        del.title = "Aufgabe löschen";
                        del.className = "text-xs text-slate-600 hover:text-red-400 p-1.5 cursor-pointer";
                        del.textContent = "✕";
                        del.addEventListener("click", function () { deleteTask(q.id); });

                        actions.appendChild(editBtn);
                        actions.appendChild(del);

                        row.appendChild(left);
                        row.appendChild(actions);
                        secDiv.appendChild(row);
                    });

                    container.appendChild(secDiv);
                });
            }

            function renderJournal() {
                const anchors = gameData.perspectiveAnchors || DEFAULT_ANCHORS;
                if (byId("perspectiveAnchorText") && anchors.length > 0) {
                    byId("perspectiveAnchorText").textContent = "„" + anchors[currentAnchorIndex % anchors.length] + "“";
                }

                const moodWrap = byId("journalMoodContainer");
                if (moodWrap) {
                    moodWrap.innerHTML = "";
                    JOURNAL_MOODS.forEach(function (mood) {
                        const active = selectedJournalMood === mood;
                        const btn = document.createElement("button");
                        btn.type = "button";
                        btn.className = active
                            ? "w-10 h-10 rounded-xl text-xl bg-purple-500/30 border border-purple-400 cursor-pointer"
                            : "w-10 h-10 rounded-xl text-xl bg-slate-950 border border-slate-800 hover:border-slate-600 cursor-pointer";
                        btn.textContent = mood;
                        btn.setAttribute("aria-label", "Stimmung " + mood);
                        btn.addEventListener("click", function () {
                            selectedJournalMood = mood;
                            renderJournal();
                        });
                        moodWrap.appendChild(btn);
                    });
                }

                const tagsWrap = byId("journalTagsContainer");
                if (tagsWrap) {
                    tagsWrap.innerHTML = "";
                    JOURNAL_TAGS.forEach(function (tag) {
                        const active = selectedJournalTags.indexOf(tag) >= 0;
                        const btn = document.createElement("button");
                        btn.type = "button";
                        btn.className = active
                            ? "px-2.5 py-1 rounded-lg text-[11px] font-bold bg-purple-500 text-slate-950 cursor-pointer"
                            : "px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-slate-950 border border-slate-800 text-slate-400 cursor-pointer";
                        btn.textContent = tag;
                        btn.addEventListener("click", function () {
                            if (active) {
                                selectedJournalTags = selectedJournalTags.filter(function (t) { return t !== tag; });
                            } else {
                                selectedJournalTags.push(tag);
                            }
                            renderJournal();
                        });
                        tagsWrap.appendChild(btn);
                    });
                }

                const list = byId("journalEntriesList");
                if (!list) return;
                list.innerHTML = "";
                (gameData.journalEntries || []).slice(0, 25).forEach(function (entry) {
                    const bodyText = entry.text || entry.content || entry.note || entry.message || "";
                    const diaryText = entry.diary || "";
                    const card = document.createElement("div");
                    card.className = "bg-slate-900 border border-slate-800 rounded-2xl p-3.5 space-y-1.5";
                    card.innerHTML =
                        '<div class="flex items-center justify-between text-[11px] text-slate-400">' +
                            "<span>" + (entry.mood ? entry.mood + " " : "") + formatDeDate(entry.date) + "</span>" +
                            '<span class="text-purple-300 font-semibold">' + (entry.tags || []).join(" • ") + "</span>" +
                        "</div>" +
                        (bodyText ? '<p class="text-sm text-slate-100 leading-relaxed"><span class="text-purple-300 font-semibold">Dankbarkeit:</span> ' + escapeHtml(bodyText) + "</p>" : "") +
                        (diaryText ? '<p class="text-sm text-slate-200 leading-relaxed whitespace-pre-wrap"><span class="text-cyan-300 font-semibold">Tagesnotiz:</span> ' + escapeHtml(diaryText) + "</p>" : "");
                    list.appendChild(card);
                });
            }

            function renderVault() {
                const items = gameData.vaultItems || [];
                if (byId("vaultCountBadge")) byId("vaultCountBadge").textContent = String(items.length);
                const archive = byId("vaultArchiveList");
                if (!archive) return;
                if (isVaultOpen) {
                    archive.classList.remove("hidden");
                } else {
                    archive.classList.add("hidden");
                }
                archive.innerHTML = "";
                items.slice(0, 25).forEach(function (v) {
                    const bodyText = v.text || v.thought || v.content || v.note || "";
                    const card = document.createElement("div");
                    card.className = "bg-slate-900/80 border border-slate-800 rounded-2xl p-3.5 space-y-1";
                    card.innerHTML =
                        '<p class="text-[11px] text-blue-400 font-semibold">🔒 Eingeschlossen am ' + formatDeDate(v.date) + "</p>" +
                        '<p class="text-xs text-slate-300">' + escapeHtml(bodyText) + "</p>";
                    archive.appendChild(card);
                });
            }

            function renderMemories() {
                const sel = byId("memoryCategorySelect");
                if (sel && sel.options.length === 0) {
                    (gameData.memoryCategories || DEFAULT_MEMORY_CATEGORIES).forEach(function (c, idx) {
                        const opt = document.createElement("option");
                        const rawName = c.label || c.name || c.title || c.text || c.category || ("Kategorie " + (idx + 1));
                        const prefix = c.icon || c.emoji ? (c.icon || c.emoji) + " " : "";
                        opt.value = c.id || ("mcat_" + idx);
                        opt.textContent = prefix + rawName;
                        sel.appendChild(opt);
                    });
                }

                const list = byId("memoriesList");
                if (!list) return;
                list.innerHTML = "";
                (gameData.daughterMemories || []).slice(0, 30).forEach(function (m) {
                    const cat = (gameData.memoryCategories || []).find(function (c) { return c.id === m.categoryId || c.id === m.category; });
                    const catLabel = cat
                        ? ((cat.icon || cat.emoji ? (cat.icon || cat.emoji) + " " : "") + (cat.label || cat.name || cat.title || cat.text || "Moment"))
                        : (m.categoryLabel || m.categoryName || "Moment");
                    const bodyText = m.text || m.content || m.quote || m.note || m.title || "";
                    const card = document.createElement("div");
                    card.className = "bg-slate-900 border border-slate-800 rounded-2xl p-3.5 space-y-1";
                    card.innerHTML =
                        '<div class="flex items-center justify-between text-[11px] text-slate-400">' +
                            '<span class="text-pink-300 font-bold">' + catLabel + "</span>" +
                            "<span>" + formatDeDate(m.date) + "</span>" +
                        "</div>" +
                        '<p class="text-sm text-white">' + escapeHtml(bodyText) + "</p>";
                    list.appendChild(card);
                });
            }

            // ==================== LOKALE SCHATZKAMMER (11 KATEGORIEN STATT MET-API) ====================
            const COLLECTION_CATEGORIES = [
                { key: "art",         label: "🎨 Kunst",        json: "./collection/art_wiki.json",            folder: "./collection/art" },
                { key: "beetles",     label: "🪲 Käfer",        json: "./collection/beetles_wiki.json",        folder: "./collection/beetles" },
                { key: "birds",       label: "🐦 Vögel",        json: "./collection/birds_wiki.json",          folder: "./collection/birds" },
                { key: "butterflies", label: "🦋 Schmetterlinge", json: "./collection/butterflies_wiki_v2.json", folder: "./collection/butterflies" },
                { key: "castles",     label: "🏰 Burgen",       json: "./collection/castles_wiki.json",        folder: "./collection/castles" },
                { key: "landmarks",   label: "🏛️ Wahrzeichen",  json: "./collection/landmarks_wiki.json",      folder: "./collection/landmarks" },
                { key: "megafauna",   label: "🦣 Megafauna",    json: "./collection/megafauna_wiki.json",      folder: "./collection/megafauna" },
                { key: "military",    label: "✈️ Militär",      json: "./collection/military_wiki.json",       folder: "./collection/military" },
                { key: "minerals",    label: "💎 Mineralien",   json: "./collection/minerals_wiki.json",       folder: "./collection/minerals" },
                { key: "mushrooms",   label: "🍄 Pilze",        json: "./collection/mushrooms_wiki.json",      folder: "./collection/mushrooms" },
                { key: "reptiles",    label: "🦎 Reptilien",    json: "./collection/reptiles_wiki.json",       folder: "./collection/reptiles" }
            ];

            const localCatalogCache = {};
            let localCatalogsPreloaded = false;
            let metCategoryFilterVal = "all";
            let metSortVal = "newest";
            let metSearchQuery = "";
            let metRarityFilterVal = "all";
            let metOwnedFilterVal = "owned";

            async function loadCategoryCatalog(catKey) {
                if (Array.isArray(localCatalogCache[catKey]) && localCatalogCache[catKey].length > 0) {
                    return localCatalogCache[catKey];
                }
                const cat = COLLECTION_CATEGORIES.find(function (c) { return c.key === catKey; });
                if (!cat) return [];
                const res = await fetch(cat.json);
                if (!res.ok) throw new Error(cat.json + " konnte nicht geladen werden (HTTP " + res.status + ")");
                const data = await res.json();
                localCatalogCache[catKey] = Array.isArray(data) ? data : [];
                return localCatalogCache[catKey];
            }

            async function hydrateFactsIntoCollections() {
                let changed = false;

                await Promise.all(
                    COLLECTION_CATEGORIES.map(function (c) {
                        return loadCategoryCatalog(c.key).catch(function () { return []; });
                    })
                );

                const metMap = new Map();
                COLLECTION_CATEGORIES.forEach(function (c) {
                    const arr = localCatalogCache[c.key] || [];
                    arr.forEach(function (item) {
                        metMap.set(c.key + ":" + String(item.id), item);
                    });
                });

                (gameData.metCollection || []).forEach(function (entry) {
                    const key = (entry.categoryKey || "") + ":" + String(entry.objectID || "");
                    const src = metMap.get(key);
                    if (src && Array.isArray(src.facts) && src.facts.length > 0) {
                        const cur = Array.isArray(entry.facts) ? entry.facts : [];
                        if (cur.length === 0 || cur.join("|") !== src.facts.slice(0, 3).join("|")) {
                            entry.facts = src.facts.slice(0, 3);
                            changed = true;
                        }
                    }
                });

                try {
                    const wpCatalog = await loadWpMuseumCatalog();
                    const wpMap = new Map(wpCatalog.map(function (item) { return [String(item.id), item]; }));
                    (gameData.wpMuseumCollection || []).forEach(function (entry) {
                        const src = wpMap.get(String(entry.id));
                        if (src && Array.isArray(src.facts) && src.facts.length > 0) {
                            const cur = Array.isArray(entry.facts) ? entry.facts : [];
                            if (cur.length === 0 || cur.join("|") !== src.facts.slice(0, 3).join("|")) {
                                entry.facts = src.facts.slice(0, 3);
                                changed = true;
                            }
                        }
                    });
                } catch (e) {}

                if (changed) {
                    scheduleCloudSave();
                }
            }

            async function preloadAllCollectionCatalogs() {
                if (localCatalogsPreloaded) return;
                localCatalogsPreloaded = true;
                await Promise.all(
                    COLLECTION_CATEGORIES.map(function (c) {
                        return loadCategoryCatalog(c.key).catch(function () { return []; });
                    })
                );
                await hydrateFactsIntoCollections();
                renderMetCollection();
            }

            function getTotalItemsCount() {
                let total = 0;
                COLLECTION_CATEGORIES.forEach(function (c) {
                    const arr = localCatalogCache[c.key];
                    if (Array.isArray(arr)) total += arr.length;
                });
                return total || 897;
            }

            function getRarityColorClass(rarity) {
                const r = String(rarity || "common").toLowerCase();
                if (r === "legendary") return "text-yellow-300";
                if (r === "epic") return "text-amber-400";
                if (r === "rare") return "text-blue-400";
                if (r === "uncommon") return "text-emerald-400";
                return "text-slate-300";
            }

            function grantMetPack(amount, reason) {
                const add = Math.max(1, Number(amount) || 1);
                gameData.unopenedMetPacks = (Number(gameData.unopenedMetPacks) || 0) + add;
                showToast("🏛️ +" + add + " Schatzkammer-Pack (" + reason + ")!", "success");
                renderMetCollection();
            }

            async function openMetPack() {
                const packs = Number(gameData.unopenedMetPacks) || 0;
                if (packs <= 0) {
                    showToast("Kein Pack verfügbar – schließe erst Ziele ab!", "info");
                    return;
                }
                const btn = byId("drawMetBtn");
                if (btn) {
                    btn.disabled = true;
                    btn.textContent = "⏳ Ziehe 3 Karten...";
                }

                try {
                    const targetCats = (metCategoryFilterVal && metCategoryFilterVal !== "all")
                        ? [COLLECTION_CATEGORIES.find(function (c) { return c.key === metCategoryFilterVal; })].filter(Boolean)
                        : COLLECTION_CATEGORIES;

                    const MET_RARITY_WEIGHTS = {
                        common: 50,
                        uncommon: 25,
                        rare: 15,
                        epic: 8,
                        legendary: 2
                    };

                    function pickWeightedByRarity(pool) {
                        const grouped = { common: [], uncommon: [], rare: [], epic: [], legendary: [] };
                        pool.forEach(function (item) {
                            const r = String(item.rarity || "common").toLowerCase();
                            if (grouped[r]) grouped[r].push(item);
                            else grouped.common.push(item);
                        });

                        const availableTiers = Object.keys(MET_RARITY_WEIGHTS).filter(function (t) {
                            return grouped[t] && grouped[t].length > 0;
                        });
                        if (!availableTiers.length) {
                            return pool[Math.floor(Math.random() * pool.length)];
                        }

                        const totalWeight = availableTiers.reduce(function (sum, t) {
                            return sum + MET_RARITY_WEIGHTS[t];
                        }, 0);

                        let roll = Math.random() * totalWeight;
                        let chosenTier = availableTiers[0];
                        for (let j = 0; j < availableTiers.length; j++) {
                            const tier = availableTiers[j];
                            roll -= MET_RARITY_WEIGHTS[tier];
                            if (roll <= 0) {
                                chosenTier = tier;
                                break;
                            }
                        }

                        const tierPool = grouped[chosenTier];
                        return tierPool[Math.floor(Math.random() * tierPool.length)];
                    }

                    const picks = [];
                    for (let i = 0; i < 3; i++) {
                        const cat = targetCats[Math.floor(Math.random() * targetCats.length)];
                        const pool = await loadCategoryCatalog(cat.key);
                        if (!pool.length) continue;
                        const raw = pickWeightedByRarity(pool);
                        picks.push({ raw: raw, cat: cat });
                    }
                    if (!picks.length) throw new Error("Keine lokalen Einträge gefunden.");

                    gameData.unopenedMetPacks = Math.max(0, packs - 1);
                    if (!Array.isArray(gameData.metCollection)) gameData.metCollection = [];

                    let newCount = 0;
                    let dupCount = 0;
                    let dupXp = 0;

                    picks.forEach(function (p) {
                        const item = p.raw;
                        const cat = p.cat;
                        const uid = cat.key + ":" + item.id;
                        const rawImgPath = String(item.image || (cat.folder + "/" + item.id + ".jpg"));
                        const cleanPath = rawImgPath.replace(/^\.\//, "").replace(/^\/+/, "");
                        const imgPath = cleanPath.toLowerCase().startsWith("collection/")
                            ? ("./" + cleanPath)
                            : ("./collection/" + cleanPath);
                        const existing = gameData.metCollection.find(function (a) {
                            return a.uid === uid || String(a.objectID) === String(item.id);
                        });

                        if (existing) {
                            existing.count = (existing.count || 1) + 1;
                            dupCount += 1;
                            dupXp += 20;
                            gameData.duplicateDust = (Number(gameData.duplicateDust) || 0) + 8;
                        } else {
                            gameData.metCollection.unshift({
                                uid: uid,
                                objectID: item.id,
                                title: item.name || "Unbenannt",
                                artistDisplayName: item.region || "",
                                objectDate: item.stat2_value || "",
                                categoryKey: cat.key,
                                categoryLabel: cat.label,
                                rarity: item.rarity || "Common",
                                subCategory: item.category || "",
                                generation: item.generation || "",
                                flag: item.flag || "",
                                stat1_label: item.stat1_label || "",
                                stat1_value: item.stat1_value || "",
                                stat2_label: item.stat2_label || "",
                                stat2_value: item.stat2_value || "",
                                stat3_label: item.stat3_label || "",
                                stat3_value: item.stat3_value || "",
                                image: imgPath,
                                imageLarge: imgPath,
                                objectURL: item.wiki_url || "",
                                facts: Array.isArray(item.facts) ? item.facts.slice(0, 3) : [],
                                count: 1,
                                date: getTodayIso()
                            });
                            newCount += 1;
                        }
                    });

                    if (dupXp > 0) gameData.xp = (Number(gameData.xp) || 0) + dupXp;

                    showToast(
                        dupCount > 0
                            ? ("🏛️ 3 Karten: " + newCount + " neu, " + dupCount + " Duplikat(e) (+" + dupXp + " XP)")
                            : ("🏛️ 3 neue Karten zur Schatzkammer hinzugefügt!"),
                        "success"
                    );

                    checkAndUnlockBadges();
                    renderMetCollection();
                    renderHeaderAndStats();
                    renderAlbum();
                    scheduleCloudSave();
                } catch (err) {
                    console.error("Schatzkammer-Fehler:", err);
                    showToast("Fehler: " + (err.message || "JSON nicht ladbar"), "error");
                    renderMetCollection();
                }
            }

            function buildCollectionCardHtml(opts) {
                const rarity = String(opts.rarity || "Common").toLowerCase();
                const isHolo = rarity === "legendary" && !opts.isMissing;
                const safeTitle = escapeHtml(opts.title || "Karte");
                const safeSubtitle = escapeHtml(opts.subtitle || "");
                const safeBadge = escapeHtml(opts.badge || opts.rarity || "Common");
                const safeFooter = escapeHtml(opts.footer || "Sammlerstück");
                const imgHtml = opts.image
                    ? '<img src="' + opts.image + '" alt="' + safeTitle + '" class="w-full h-full object-cover" loading="lazy">'
                    : '<div class="w-full h-full flex items-center justify-center text-slate-700 text-2xl font-bold">?</div>';
                return (isHolo ? '<div class="absolute inset-0 tcg-card-holo z-10"></div>' : "") +
                    '<div class="flex items-start justify-between gap-1 w-full z-20">' +
                        '<div class="min-w-0">' +
                            '<p class="text-[11px] font-extrabold truncate ' + (opts.isMissing ? "text-slate-500" : "text-white") + '">' + (opts.isMissing ? "???" : safeTitle) + '</p>' +
                            '<p class="text-[9px] text-slate-400 truncate">' + safeSubtitle + '</p>' +
                        '</div>' +
                        '<span class="px-1.5 py-0.5 rounded bg-slate-950/90 border border-slate-700 text-[9px] font-extrabold uppercase shrink-0 ' + getRarityColorClass(rarity) + '">' + safeBadge + '</span>' +
                    '</div>' +
                    '<div class="relative flex-1 min-h-0 w-full rounded-lg overflow-hidden bg-slate-950 border border-slate-800">' +
                        imgHtml +
                        (!opts.isMissing && (opts.count || 1) > 1
                            ? '<span class="absolute top-1 right-1 px-1.5 py-0.5 rounded bg-slate-950/90 border border-slate-700 text-[9px] font-extrabold text-amber-300">x' + opts.count + '</span>'
                            : "") +
                    '</div>' +
                    '<div class="bg-slate-950/85 border border-slate-800 rounded-lg px-2 py-1 z-20">' +
                        '<p class="text-[9px] font-semibold text-slate-200 truncate text-center">' + (opts.isMissing ? "Noch nicht gezogen" : safeFooter) + '</p>' +
                    '</div>';
            }

            function renderMetCollection() {
                const list = Array.isArray(gameData.metCollection) ? gameData.metCollection : [];
                const packs = Number(gameData.unopenedMetPacks) || 0;
                const totalAll = getTotalItemsCount();

                // Zähler pro Kategorie berechnen
                const ownedByCat = {};
                list.forEach(function (a) {
                    if (a && a.categoryKey) {
                        ownedByCat[a.categoryKey] = (ownedByCat[a.categoryKey] || 0) + 1;
                    }
                });

                const activeOwned = metCategoryFilterVal === "all"
                    ? list.length
                    : (ownedByCat[metCategoryFilterVal] || 0);
                const activeTotal = metCategoryFilterVal === "all"
                    ? totalAll
                    : (Array.isArray(localCatalogCache[metCategoryFilterVal]) ? localCatalogCache[metCategoryFilterVal].length : 0);

                if (byId("metCounterBadge")) {
                    byId("metCounterBadge").textContent = activeTotal > 0
                        ? (activeOwned + " / " + activeTotal + " Karten")
                        : (activeOwned + " Karten");
                }

                const btn = byId("drawMetBtn");
                if (btn) {
                    btn.disabled = packs <= 0;
                    btn.textContent = packs > 0
                        ? ("🎁 Pack öffnen (" + packs + ")")
                        : "🔒 Packs (0)";
                }

                const sel = byId("metCategoryFilter");
                if (sel) {
                    sel.innerHTML = '<option value="all">Alle Kategorien (' + list.length + ' / ' + totalAll + ')</option>';
                    COLLECTION_CATEGORIES.forEach(function (c) {
                        const opt = document.createElement("option");
                        opt.value = c.key;
                        const catOwned = ownedByCat[c.key] || 0;
                        const catTotal = Array.isArray(localCatalogCache[c.key]) ? localCatalogCache[c.key].length : 0;
                        opt.textContent = c.label + " (" + catOwned + (catTotal > 0 ? " / " + catTotal : "") + ")";
                        sel.appendChild(opt);
                    });
                    sel.value = metCategoryFilterVal || "all";
                }

                const grid = byId("metGrid");
                if (!grid) return;
                grid.innerHTML = "";

                const RARITY_RANK = { legendary: 5, epic: 4, rare: 3, uncommon: 2, common: 1 };
                const qMet = String(metSearchQuery || "").trim().toLowerCase();
                let sourcePool = list.map(function (a) { return Object.assign({}, a, { _isMissing: false }); });
                if (metOwnedFilterVal === "all" || metOwnedFilterVal === "missing") {
                    const ownedUids = {};
                    list.forEach(function (a) { ownedUids[a.uid || (a.categoryKey + ":" + a.objectID)] = true; });
                    COLLECTION_CATEGORIES.forEach(function (cat) {
                        const catArr = localCatalogCache[cat.key];
                        if (!Array.isArray(catArr)) return;
                        catArr.forEach(function (item) {
                            const uid = cat.key + ":" + item.id;
                            if (!ownedUids[uid]) {
                                const rawImgPath = String(item.image || (cat.folder + "/" + item.id + ".jpg"));
                                const cleanPath = rawImgPath.replace(/^\.\//, "").replace(/^\/+/, "");
                                const imgPath = cleanPath.toLowerCase().startsWith("collection/") ? ("./" + cleanPath) : ("./collection/" + cleanPath);
                                sourcePool.push({
                                    uid: uid,
                                    objectID: item.id,
                                    title: item.name || "Unbenannt",
                                    artistDisplayName: item.region || "",
                                    categoryKey: cat.key,
                                    categoryLabel: cat.label,
                                    rarity: item.rarity || "Common",
                                    image: imgPath,
                                    count: 0,
                                    _isMissing: true
                                });
                            }
                        });
                    });
                }
                const visible = sourcePool.filter(function (a) {
                    if (metCategoryFilterVal !== "all" && a.categoryKey !== metCategoryFilterVal) return false;
                    if (metRarityFilterVal !== "all" && String(a.rarity || "common").toLowerCase() !== metRarityFilterVal) return false;
                    if (metOwnedFilterVal === "owned" && a._isMissing) return false;
                    if (metOwnedFilterVal === "missing" && !a._isMissing) return false;
                    if (metOwnedFilterVal === "duplicates" && (a._isMissing || (a.count || 1) < 2)) return false;
                    if (qMet) {
                        const hay = (String(a.title || "") + " " + String(a.artistDisplayName || "") + " " + String(a.categoryLabel || "")).toLowerCase();
                        if (hay.indexOf(qMet) < 0) return false;
                    }
                    return true;
                }).slice();
                if (metSortVal === "rarity_desc") {
                    visible.sort(function (a, b) {
                        const ra = RARITY_RANK[String(a.rarity || "common").toLowerCase()] || 0;
                        const rb = RARITY_RANK[String(b.rarity || "common").toLowerCase()] || 0;
                        if (rb !== ra) return rb - ra;
                        return String(a.title || "").localeCompare(String(b.title || ""));
                    });
                } else if (metSortVal === "rarity_asc") {
                    visible.sort(function (a, b) {
                        const ra = RARITY_RANK[String(a.rarity || "common").toLowerCase()] || 0;
                        const rb = RARITY_RANK[String(b.rarity || "common").toLowerCase()] || 0;
                        if (ra !== rb) return ra - rb;
                        return String(a.title || "").localeCompare(String(b.title || ""));
                    });
                } else if (metSortVal === "name") {
                    visible.sort(function (a, b) {
                        return String(a.title || "").localeCompare(String(b.title || ""));
                    });
                }

                if (visible.length === 0) {
                    grid.innerHTML = '<p class="col-span-full text-xs text-slate-500 text-center py-8">Noch keine Karten in dieser Kategorie. Öffne oben ein Pack!</p>';
                    return;
                }

                visible.forEach(function (a) {
                    const rarity = String(a.rarity || "Common").toLowerCase();
                    const isHolo = rarity === "legendary";
                    const topRightBadge = a.generation ? a.generation : (a.rarity || "Common");
                    const titleWithFlag = (a.flag ? a.flag + " " : "") + (a.title || "Karte");

                    const statParts = [a.stat1_value, a.stat2_value, a.artistDisplayName]
                        .filter(Boolean)
                        .slice(0, 3)
                        .join(" | ");

                    const el = document.createElement("button");
                    el.type = "button";
                    el.className = "col-card rarity-" + rarity + (a._isMissing ? " is-missing" : " cursor-pointer transition transform hover:scale-[1.02]");
                    if (!a._isMissing) {
                        el.addEventListener("click", function () { openMetZoom(a.objectID); });
                    }
                    el.innerHTML = buildCollectionCardHtml({
                        title: titleWithFlag,
                        subtitle: a.categoryLabel || "",
                        badge: topRightBadge,
                        rarity: rarity,
                        image: a.image || a.imageLarge || "",
                        footer: statParts || a.subCategory || "Sammlerstück",
                        count: a.count || 1,
                        isMissing: Boolean(a._isMissing)
                    });

                    grid.appendChild(el);
                });
            }

            // ==================== AMIIBO-REGAL (LOKALE amiibo.json & /images) ====================
            let amiiboCatalogCache = null;
            let amiiboSeriesFilterVal = "all";
            let amiiboOwnedFilterVal = "owned";
            let currentAmiiboZoomList = [];
            let currentAmiiboZoomIndex = -1;

            function getAmiiboKey(item) {
                if (!item) return "";
                return String((item.head || "") + (item.tail || "") || item.image || item.name || "");
            }

            async function loadAmiiboCatalog() {
                if (Array.isArray(amiiboCatalogCache) && amiiboCatalogCache.length > 0) {
                    return amiiboCatalogCache;
                }
                const res = await fetch("./amiibo.json");
                if (!res.ok) throw new Error("amiibo.json konnte nicht geladen werden (HTTP " + res.status + ")");
                const data = await res.json();
                const parsed = [];

                if (data && data.amiibos && typeof data.amiibos === "object" && !Array.isArray(data.amiibos)) {
                    const seriesMap = data.amiibo_series || {};
                    const gameMap = data.game_series || {};
                    const typesMap = data.types || {};
                    Object.keys(data.amiibos).forEach(function (hexKey) {
                        const entry = data.amiibos[hexKey];
                        if (!entry) return;
                        const rawName = (typeof entry === "string")
                            ? entry
                            : (entry.name || entry.character || entry.title || "");
                        if (!rawName) return;

                        const cleanHex = String(hexKey).replace(/^0x/i, "").padStart(16, "0");
                        const head = cleanHex.slice(0, 8);
                        const tail = cleanHex.slice(8, 16);
                        const gameKey = "0x" + head.slice(0, 3).toLowerCase();
                        const typeKey = "0x" + head.slice(6, 8).toLowerCase();
                        const seriesKey = "0x" + tail.slice(4, 6).toLowerCase();
                        const rawImg = (entry && typeof entry === "object" && entry.image) ? String(entry.image) : "";
                        const filename = rawImg
                            ? rawImg.split("/").pop()
                            : ("icon_" + head.toLowerCase() + "-" + tail.toLowerCase() + ".png");

                        parsed.push({
                            id: cleanHex.toLowerCase(),
                            head: head,
                            tail: tail,
                            name: rawName,
                            character: (entry && typeof entry === "object" && entry.character) ? entry.character : rawName,
                            amiiboSeries: seriesMap[seriesKey] || gameMap[gameKey] || "Sonstige",
                            gameSeries: gameMap[gameKey] || "",
                            type: typesMap[typeKey] || "Figure",
                            image: "./images/" + filename
                        });
                    });
                } else {
                    const rawList = Array.isArray(data)
                        ? data
                        : (data && Array.isArray(data.amiibo) ? data.amiibo
                            : (data && Array.isArray(data.amiibos) ? data.amiibos
                                : (data && Array.isArray(data.items) ? data.items
                                    : (data && Array.isArray(data.figures) ? data.figures
                                        : (data && Array.isArray(data.data) ? data.data : [])))));

                    rawList.forEach(function (a, idx) {
                        if (!a) return;
                        const rawName = (typeof a === "string")
                            ? a
                            : (a.name || a.character || a.title || "");
                        if (!rawName) return;

                        const id = (a.head && a.tail) ? (String(a.head) + String(a.tail)) : (a.id || ("amiibo_" + idx));
                        const rawImg = (typeof a === "object" && a.image) ? String(a.image) : "";
                        const filename = rawImg ? rawImg.split("/").pop() : "";

                        parsed.push({
                            id: String(id),
                            head: (typeof a === "object" && a.head) ? a.head : "",
                            tail: (typeof a === "object" && a.tail) ? a.tail : "",
                            name: rawName,
                            character: (typeof a === "object" && a.character) ? a.character : rawName,
                            amiiboSeries: (typeof a === "object" && (a.amiiboSeries || a.gameSeries || a.series)) ? (a.amiiboSeries || a.gameSeries || a.series) : "Sonstige",
                            gameSeries: (typeof a === "object" && a.gameSeries) ? a.gameSeries : "",
                            type: (typeof a === "object" && a.type) ? a.type : "Figure",
                            image: filename ? ("./images/" + filename) : rawImg
                        });
                    });
                }

                if (!parsed.length) {
                    console.error("Unbekannte oder leere amiibo.json-Struktur:", {
                        topLevelKeys: data && typeof data === "object" ? Object.keys(data) : typeof data,
                        sample: data
                    });
                    throw new Error("amiibo.json enthält keine Einträge (Struktur in Konsole prüfen).");
                }
                amiiboCatalogCache = parsed;
                return amiiboCatalogCache;
            }

            function grantAmiiboPack(amount, reason) {
                const add = Math.max(1, Number(amount) || 1);
                gameData.unopenedAmiiboPacks = (Number(gameData.unopenedAmiiboPacks) || 0) + add;
                showToast("🎮 +" + add + " Amiibo-Pack (" + reason + ")!", "success");
                renderAmiiboCollection();
                renderHeaderAndStats();
            }

            async function openAmiiboPack() {
                const packs = Number(gameData.unopenedAmiiboPacks) || 0;
                if (packs <= 0) {
                    showToast("Kein Amiibo-Pack verfügbar – schließe erst Ziele ab!", "info");
                    return;
                }
                const btn = byId("drawAmiiboBtn");
                if (btn) {
                    btn.disabled = true;
                    btn.textContent = "⏳ Ziehe Figur...";
                }
                try {
                    const catalog = await loadAmiiboCatalog();
                    const pool = (amiiboSeriesFilterVal && amiiboSeriesFilterVal !== "all")
                        ? catalog.filter(function (a) { return a.amiiboSeries === amiiboSeriesFilterVal; })
                        : catalog;
                    const activePool = pool.length > 0 ? pool : catalog;
                    const pick = activePool[Math.floor(Math.random() * activePool.length)];
                    const key = getAmiiboKey(pick);

                    gameData.unopenedAmiiboPacks = Math.max(0, packs - 1);
                    if (!Array.isArray(gameData.amiiboCollection)) gameData.amiiboCollection = [];
                    const existing = gameData.amiiboCollection.find(function (a) { return getAmiiboKey(a) === key; });

                    if (existing) {
                        existing.count = (existing.count || 1) + 1;
                        gameData.xp = (Number(gameData.xp) || 0) + 25;
                        gameData.duplicateDust = (Number(gameData.duplicateDust) || 0) + 10;
                        showToast("🎮 Duplikat: " + pick.name + " (+25 XP • +10 Staub)", "info");
                    } else {
                        gameData.amiiboCollection.unshift({
                            id: key,
                            head: pick.head || "",
                            tail: pick.tail || "",
                            name: pick.name,
                            character: pick.character || pick.name,
                            amiiboSeries: pick.amiiboSeries || "Amiibo",
                            gameSeries: pick.gameSeries || "",
                            type: pick.type || "Figure",
                            image: pick.image,
                            count: 1,
                            date: getTodayIso()
                        });
                        showToast("🎮 Neue Amiibo-Figur: " + pick.name + "!", "success");
                    }
                    renderAmiiboCollection();
                    renderHeaderAndStats();
                    scheduleCloudSave();
                } catch (err) {
                    showToast("Amiibo-Fehler: " + (err.message || "amiibo.json nicht erreichbar"), "error");
                    renderAmiiboCollection();
                }
            }

            function renderAmiiboCollection() {
                const list = Array.isArray(gameData.amiiboCollection) ? gameData.amiiboCollection : [];
                const packs = Number(gameData.unopenedAmiiboPacks) || 0;

                if (byId("amiiboCounterBadge")) {
                    byId("amiiboCounterBadge").textContent = list.length + " Figuren";
                }
                if (byId("amiiboPacksBadge")) {
                    byId("amiiboPacksBadge").textContent = "🎁 " + packs + (packs === 1 ? " Pack" : " Packs");
                }
                if (byId("headerAmiiboCount")) {
                    byId("headerAmiiboCount").textContent = String(packs);
                }

                const btn = byId("drawAmiiboBtn");
                if (btn) {
                    btn.disabled = packs <= 0;
                    btn.textContent = packs > 0
                        ? ("🎁 Amiibo-Pack öffnen (" + packs + ")")
                        : "🔒 Packs (0)";
                }

                const sel = byId("amiiboSeriesFilter");
                if (sel) {
                    const currentVal = sel.value || amiiboSeriesFilterVal || "all";
                    const seriesSet = {};
                    list.forEach(function (a) { if (a.amiiboSeries) seriesSet[a.amiiboSeries] = true; });
                    if (Array.isArray(amiiboCatalogCache)) {
                        amiiboCatalogCache.forEach(function (a) { if (a.amiiboSeries) seriesSet[a.amiiboSeries] = true; });
                    }
                    const seriesNames = Object.keys(seriesSet).sort();
                    if (sel.options.length !== seriesNames.length + 1) {
                        sel.innerHTML = '<option value="all">Alle Serien</option>';
                        seriesNames.forEach(function (sName) {
                            const opt = document.createElement("option");
                            opt.value = sName;
                            opt.textContent = sName;
                            sel.appendChild(opt);
                        });
                    }
                    sel.value = seriesNames.indexOf(currentVal) >= 0 ? currentVal : "all";
                    amiiboSeriesFilterVal = sel.value;
                }

                const grid = byId("amiiboGrid");
                if (!grid) return;
                grid.innerHTML = "";

                let sourceAmiibo = list.map(function (a) { return Object.assign({}, a, { _isMissing: false }); });
                if ((amiiboOwnedFilterVal === "all" || amiiboOwnedFilterVal === "missing") && Array.isArray(amiiboCatalogCache)) {
                    const ownedKeys = {};
                    list.forEach(function (a) { ownedKeys[getAmiiboKey(a)] = true; });
                    amiiboCatalogCache.forEach(function (a) {
                        const k = getAmiiboKey(a);
                        if (!ownedKeys[k]) sourceAmiibo.push(Object.assign({}, a, { count: 0, _isMissing: true }));
                    });
                }
                const visible = sourceAmiibo.filter(function (a) {
                    if (amiiboSeriesFilterVal !== "all" && a.amiiboSeries !== amiiboSeriesFilterVal) return false;
                    if (amiiboOwnedFilterVal === "owned" && a._isMissing) return false;
                    if (amiiboOwnedFilterVal === "missing" && !a._isMissing) return false;
                    if (amiiboOwnedFilterVal === "duplicates" && (a._isMissing || (a.count || 1) < 2)) return false;
                    return true;
                });

                if (visible.length === 0) {
                    grid.innerHTML = '<p class="col-span-full text-xs text-slate-500 text-center py-8">Noch keine Amiibo-Figuren in dieser Ansicht. Öffne oben ein Amiibo-Pack!</p>';
                    return;
                }

                visible.forEach(function (a) {
                    const el = document.createElement("button");
                    el.type = "button";
                    el.className = "bg-slate-900 border " + (a._isMissing ? "border-slate-800 border-dashed opacity-70 amiibo-missing" : "border-rose-500/35 hover:border-rose-400 cursor-pointer transition transform hover:scale-[1.02]") + " rounded-2xl p-2.5 flex flex-col items-center text-center gap-1.5 relative";
                    if (!a._isMissing) el.addEventListener("click", function () { openAmiiboZoom(getAmiiboKey(a)); });
                    el.innerHTML =
                        ((a.count || 1) > 1
                            ? '<span class="absolute top-2 right-2 px-1.5 py-0.5 rounded-md bg-slate-950/90 border border-slate-700 text-[10px] font-extrabold text-rose-300 z-10">x' + a.count + "</span>"
                            : "") +
                        '<div class="w-full aspect-square rounded-xl overflow-hidden bg-slate-950 border border-slate-800/80 flex items-center justify-center p-2">' +
                            '<img src="' + (a.image || "") + '" alt="' + String(a.name || "Amiibo").replace(/"/g, "&quot;") + '" class="max-w-full max-h-full object-contain" loading="lazy">' +
                        "</div>" +
                        '<p class="text-[11px] font-bold text-white truncate w-full">' + (a.name || "Amiibo") + "</p>" +
                        '<p class="text-[10px] text-rose-300/90 truncate w-full">' + (a.amiiboSeries || a.gameSeries || "") + "</p>";
                    grid.appendChild(el);
                });
            }

            function renderAmiiboZoomAtIndex(idx) {
                if (!currentAmiiboZoomList.length) return;
                const safeIdx = ((idx % currentAmiiboZoomList.length) + currentAmiiboZoomList.length) % currentAmiiboZoomList.length;
                currentAmiiboZoomIndex = safeIdx;
                const a = currentAmiiboZoomList[safeIdx];
                if (byId("amiiboZoomName")) byId("amiiboZoomName").textContent = a.name || "Amiibo";
                if (byId("amiiboZoomMeta")) byId("amiiboZoomMeta").textContent = [a.amiiboSeries, a.type].filter(Boolean).join(" • ");
                if (byId("amiiboZoomImg")) byId("amiiboZoomImg").src = a.image || "";
                if (byId("amiiboZoomCount")) byId("amiiboZoomCount").textContent = "Anzahl: " + (a.count || 1);
                if (byId("amiiboZoomDate")) byId("amiiboZoomDate").textContent = a.date ? ("Erhalten: " + formatDeDate(a.date)) : "";
                const showArrows = currentAmiiboZoomList.length > 1;
                if (byId("prevAmiiboZoomBtn")) byId("prevAmiiboZoomBtn").classList.toggle("hidden", !showArrows);
                if (byId("nextAmiiboZoomBtn")) byId("nextAmiiboZoomBtn").classList.toggle("hidden", !showArrows);
            }

            function openAmiiboZoom(key) {
                const list = Array.isArray(gameData.amiiboCollection) ? gameData.amiiboCollection : [];
                currentAmiiboZoomList = list.filter(function (a) {
                    return amiiboSeriesFilterVal === "all" || a.amiiboSeries === amiiboSeriesFilterVal;
                });
                const idx = currentAmiiboZoomList.findIndex(function (a) { return getAmiiboKey(a) === key; });
                if (idx < 0) return;
                renderAmiiboZoomAtIndex(idx);
                if (byId("amiiboZoomModal")) byId("amiiboZoomModal").classList.remove("hidden");
            }

            function closeAmiiboZoom() {
                if (byId("amiiboZoomModal")) byId("amiiboZoomModal").classList.add("hidden");
            }

            function renderAll() {
                renderTabs();
                renderHeaderAndStats();
                renderWeeklySection();
                renderRandomMemoryCard();
                renderTasksAndRings();
                renderStepsPanel();
                renderJournal();
                renderVault();
                renderMemories();
                renderAlbum();
                renderPokedex();
                renderCardsAlbum();
                renderMetCollection();
                renderAmiiboCollection();
                if (typeof renderElevationStats === "function") renderElevationStats();
                if (typeof renderWpMuseum === "function") renderWpMuseum();
                if (typeof updateHeaderPacksAndCompanions === "function") updateHeaderPacksAndCompanions();
                if (typeof syncMobileBottomNav === "function") syncMobileBottomNav();
            }

            function downloadBackupJson() {
                const dataStr = JSON.stringify(gameData, null, 2);
                const blob = new Blob([dataStr], { type: "application/json" });
                const url = URL.createObjectURL(blob);
                const a = document.createElement("a");
                a.href = url;
                a.download = "tages-tracker-backup-" + getTodayIso() + ".json";
                document.body.appendChild(a);
                a.click();
                document.body.removeChild(a);
                URL.revokeObjectURL(url);
                showToast("Backup heruntergeladen.", "success");
            }

            function handleUploadBackup(e) {
                const file = e.target.files && e.target.files[0];
                if (!file) return;
                const reader = new FileReader();
                reader.onload = function (ev) {
                    try {
                        const parsed = JSON.parse(String(ev.target.result));
                        gameData = migrateGameData(parsed);
                        window.gameData = gameData;
                        performDailyRollover();
                        renderAll();
                        persistToSupabaseNow();
                        showToast("Backup erfolgreich wiederhergestellt!", "success");
                    } catch (err) {
                        showToast("Ungültige Backup-Datei.", "error");
                    }
                };
                reader.readAsText(file);
                e.target.value = "";
            }

            let currentZoomCardList = [];
            let currentZoomCardIndex = -1;

            function getVisibleTcgCards() {
                const cards = Array.isArray(gameData.tcgCards) ? gameData.tcgCards : [];
                const q = String(cardSearchQuery || "").trim().toLowerCase();
                const topRarities = ["Hyper Rare", "Special Illustration Rare", "Shiny Ultra Rare", "Secret Rare"];
                const visible = cards.filter(function (c) {
                    if (cardRarityFilter !== "all" && c.rarity !== cardRarityFilter) return false;
                    if (cardTopPullsOnly && topRarities.indexOf(c.rarity) < 0) return false;
                    if (cardDuplicatesOnly && (c.count || 1) < 2) return false;
                    if (q) {
                        const hay = (String(c.name || "") + " " + String(c.setName || "") + " " + String(c.rarity || "")).toLowerCase();
                        if (hay.indexOf(q) < 0) return false;
                    }
                    return true;
                }).slice();
                if (cardSortByDex) {
                    visible.sort(function (a, b) {
                        const dexA = (a.dexNum && a.dexNum < 9999) ? Number(a.dexNum) : 9999;
                        const dexB = (b.dexNum && b.dexNum < 9999) ? Number(b.dexNum) : 9999;
                        if (dexA !== dexB) return dexA - dexB;
                        return String(a.name || "").localeCompare(String(b.name || ""));
                    });
                }
                return visible;
            }

            function renderZoomCardAtIndex(idx) {
                const list = currentZoomCardList;
                if (!list || list.length === 0) return;
                if (idx < 0) idx = list.length - 1;
                if (idx >= list.length) idx = 0;
                currentZoomCardIndex = idx;

                const card = list[idx];
                const isSir = ["Special Illustration Rare", "Hyper Rare", "Secret Rare", "Shiny Rare", "Shiny Ultra Rare"].indexOf(card.rarity) >= 0;
                if (byId("zoomCardName")) byId("zoomCardName").textContent = card.name || "Karte";
                if (byId("zoomCardMeta")) byId("zoomCardMeta").textContent = (card.setName || "TCG") + " • " + (card.rarity || "Illustration Rare");
                if (byId("zoomCardImg")) byId("zoomCardImg").src = card.imageLarge || card.image || "";
                if (byId("zoomCardHolo")) {
                    if (isSir) byId("zoomCardHolo").classList.remove("hidden");
                    else byId("zoomCardHolo").classList.add("hidden");
                }
                if (byId("zoomCardCount")) byId("zoomCardCount").textContent = "Anzahl: " + (card.count || 1) + (list.length > 1 ? "  •  " + (idx + 1) + " / " + list.length : "");
                if (byId("zoomCardDate")) byId("zoomCardDate").textContent = card.date ? ("Gezogen: " + formatDeDate(card.date)) : "";

                const prevBtn = byId("prevZoomCardBtn");
                const nextBtn = byId("nextZoomCardBtn");
                if (prevBtn && nextBtn) {
                    if (list.length > 1) {
                        prevBtn.classList.remove("hidden");
                        nextBtn.classList.remove("hidden");
                    } else {
                        prevBtn.classList.add("hidden");
                        nextBtn.classList.add("hidden");
                    }
                }
            }

            function openTcgCardZoom(card) {
                const modal = byId("tcgCardZoomModal");
                if (!modal || !card) return;
                const visible = getVisibleTcgCards();
                const foundIdx = visible.findIndex(function (c) {
                    return (c.id && card.id && c.id === card.id) || (c.name === card.name && (c.imageLarge || c.image) === (card.imageLarge || card.image));
                });
                if (foundIdx >= 0) {
                    currentZoomCardList = visible;
                    renderZoomCardAtIndex(foundIdx);
                } else {
                    currentZoomCardList = [card];
                    renderZoomCardAtIndex(0);
                }
                modal.classList.remove("hidden");
            }

            function closeTcgCardZoom() {
                const modal = byId("tcgCardZoomModal");
                if (modal) modal.classList.add("hidden");
            }

            // ==================== POKÉMON ZOOM / LIGHTBOX ====================
            let currentPokeZoomList = [];
            let currentPokeZoomIndex = -1;
            let pokeZoomMode = "art";

            function getPokemonArtworkUrl(id, isShiny) {
                const base = "https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork";
                return isShiny ? (base + "/shiny/" + id + ".png") : (base + "/" + id + ".png");
            }

            function getCaughtPokemonMap() {
                const trophies = Array.isArray(gameData.pokemonTrophies) ? gameData.pokemonTrophies : [];
                const caughtMap = {};
                trophies.forEach(function (t) {
                    if (!caughtMap[t.id] || (t.shiny && !caughtMap[t.id].shiny)) {
                        caughtMap[t.id] = t;
                    }
                });
                return caughtMap;
            }

            function getVisibleCaughtPokemonList() {
                const caughtMap = getCaughtPokemonMap();
                const todayIso = getTodayIso();
                const query = (typeof pokeSearchQuery === "string" ? pokeSearchQuery : "").trim().toLowerCase();
                const typeFilter = (typeof pokeTypeFilterVal === "string" ? pokeTypeFilterVal : "all");
                const genFilter = (typeof pokeGenFilter === "string" || typeof pokeGenFilter === "number") ? String(pokeGenFilter) : "all";
                const list = [];
                for (let id = 1; id <= 386; id++) {
                    const caught = caughtMap[id];
                    if (!caught) continue;
                    if (genFilter === "1" && id > 151) continue;
                    if (genFilter === "2" && (id < 152 || id > 251)) continue;
                    if (genFilter === "3" && id < 252) continue;
                    const isBoss = WEEKLY_BOSSES_GEN1_3.indexOf(id) >= 0;
                    const isNew = caught.date === todayIso;
                    if (pokeFilter === "new" && !isNew) continue;
                    if (pokeFilter === "shiny" && !caught.shiny) continue;
                    if (pokeFilter === "boss" && !isBoss) continue;
                    if (query) {
                        const name = (caught.name || "").toLowerCase();
                        if (name.indexOf(query) === -1 && String(id) !== query) continue;
                    }
                    if (typeFilter !== "all" && typeof getPokemonTypes === "function") {
                        const types = getPokemonTypes(id) || [];
                        if (types.indexOf(typeFilter) === -1) continue;
                    }
                    list.push(caught);
                }
                return list;
            }

            function updatePokeZoomToggleButtons() {
                const artBtn = byId("pokeViewArtBtn");
                const pixBtn = byId("pokeViewPixelBtn");
                if (artBtn && pixBtn) {
                    if (pokeZoomMode === "art") {
                        artBtn.className = "px-3 py-1.5 rounded-xl text-xs font-extrabold bg-cyan-500 text-slate-950 transition cursor-pointer";
                        pixBtn.className = "px-3 py-1.5 rounded-xl text-xs font-bold bg-slate-950 border border-slate-700 text-slate-300 transition cursor-pointer";
                    } else {
                        artBtn.className = "px-3 py-1.5 rounded-xl text-xs font-bold bg-slate-950 border border-slate-700 text-slate-300 transition cursor-pointer";
                        pixBtn.className = "px-3 py-1.5 rounded-xl text-xs font-extrabold bg-cyan-500 text-slate-950 transition cursor-pointer";
                    }
                }
            }

            function renderPokeZoomAtIndex(idx) {
                const list = currentPokeZoomList;
                if (!list || list.length === 0) return;
                if (idx < 0) idx = list.length - 1;
                if (idx >= list.length) idx = 0;
                currentPokeZoomIndex = idx;

                const entry = list[idx];
                const isShiny = Boolean(entry.shiny);
                const numStr = "#" + String(entry.id).padStart(3, "0");
                const nameStr = getPokemonNameDe(entry.id);

                if (byId("pokeZoomName")) {
                    byId("pokeZoomName").textContent = numStr + " " + nameStr + (isShiny ? " ✨" : "");
                }
                if (byId("pokeZoomMeta")) {
                    byId("pokeZoomMeta").textContent = (entry.source || "Gefangen") + " • " + (isShiny ? "Shiny" : "Normal");
                }
                if (byId("pokeZoomImg")) {
                    const img = byId("pokeZoomImg");
                    img.src = pokeZoomMode === "art"
                        ? getPokemonArtworkUrl(entry.id, isShiny)
                        : getPokemonSpriteUrl(entry.id, isShiny);
                    img.style.imageRendering = pokeZoomMode === "pixel" ? "pixelated" : "auto";
                }
                if (byId("pokeZoomPos")) {
                    byId("pokeZoomPos").textContent = (idx + 1) + " / " + list.length;
                }
                if (byId("pokeZoomDate")) {
                    byId("pokeZoomDate").textContent = entry.date ? ("Gefangen: " + formatDeDate(entry.date)) : "";
                }
                updatePokeZoomToggleButtons();
                const holoEl = byId("pokeZoomHolo");
                if (holoEl) {
                    if (isShiny) holoEl.classList.remove("hidden");
                    else holoEl.classList.add("hidden");
                }
                loadAndRenderEvoChain(entry.id);

                const prevBtn = byId("prevPokeZoomBtn");
                const nextBtn = byId("nextPokeZoomBtn");
                if (prevBtn && nextBtn) {
                    if (list.length > 1) {
                        prevBtn.classList.remove("hidden");
                        nextBtn.classList.remove("hidden");
                    } else {
                        prevBtn.classList.add("hidden");
                        nextBtn.classList.add("hidden");
                    }
                }
            }


            const EVO_CHAIN_CACHE = {};
            async function loadAndRenderEvoChain(pokeId) {
                const wrap = byId("pokeEvoChainWrap");
                const listEl = byId("pokeEvoChainList");
                if (!wrap || !listEl) return;
                listEl.innerHTML = '<span class="text-[10px] text-slate-500">Lade Evolutionen...</span>';
                wrap.classList.remove("hidden");

                try {
                    let chainIds = EVO_CHAIN_CACHE[pokeId];
                    if (!chainIds) {
                        const spRes = await fetch("https://pokeapi.co/api/v2/pokemon-species/" + pokeId);
                        if (!spRes.ok) throw new Error("species");
                        const spData = await spRes.json();
                        const evoUrl = spData.evolution_chain && spData.evolution_chain.url;
                        if (!evoUrl) throw new Error("no chain");
                        const evoRes = await fetch(evoUrl);
                        if (!evoRes.ok) throw new Error("evo");
                        const evoData = await evoRes.json();

                        const ids = [];
                        function walk(node) {
                            if (!node) return;
                            const parts = String(node.species.url || "").split("/").filter(Boolean);
                            const idNum = Number(parts[parts.length - 1]);
                            if (idNum >= 1 && idNum <= 386) ids.push(idNum);
                            (node.evolves_to || []).forEach(walk);
                        }
                        walk(evoData.chain);
                        chainIds = ids;
                        ids.forEach(function (i) { EVO_CHAIN_CACHE[i] = ids; });
                    }

                    if (!chainIds || chainIds.length <= 1) {
                        wrap.classList.add("hidden");
                        return;
                    }

                    const caughtMap = getCaughtPokemonMap();
                    listEl.innerHTML = "";
                    chainIds.forEach(function (cid, idx) {
                        if (idx > 0) {
                            const arrow = document.createElement("span");
                            arrow.className = "text-slate-500 text-xs font-bold";
                            arrow.textContent = "→";
                            listEl.appendChild(arrow);
                        }
                        const isCaught = Boolean(caughtMap[cid]);
                        const btn = document.createElement("button");
                        btn.type = "button";
                        btn.className = "flex flex-col items-center px-2 py-1 rounded-xl border text-[10px] font-bold transition " +
                            (cid === Number(pokeId)
                                ? "bg-cyan-500/20 border-cyan-400 text-cyan-200"
                                : isCaught
                                    ? "bg-slate-900 border-slate-700 hover:border-emerald-400 text-slate-200 cursor-pointer"
                                    : "bg-slate-950 border-slate-800 text-slate-500");
                        btn.innerHTML =
                            '<img src="' + getPokemonSpriteUrl(cid, isCaught && caughtMap[cid].shiny) + '" alt="" class="w-10 h-10 object-contain ' + (isCaught ? "" : "brightness-0 invert opacity-25") + '" style="image-rendering: pixelated;">' +
                            '<span>' + getPokemonNameDe(cid) + '</span>';
                        if (isCaught && cid !== Number(pokeId)) {
                            btn.addEventListener("click", function () { openPokeZoom(cid); });
                        }
                        listEl.appendChild(btn);
                    });
                } catch (e) {
                    wrap.classList.add("hidden");
                }
            }

            function openPokeZoom(pokeId) {
                const modal = byId("pokeZoomModal");
                if (!modal) return;
                const list = getVisibleCaughtPokemonList();
                if (!list.length) return;
                const idx = list.findIndex(function (t) { return Number(t.id) === Number(pokeId); });
                currentPokeZoomList = list;
                renderPokeZoomAtIndex(idx >= 0 ? idx : 0);
                modal.classList.remove("hidden");
            }

            function closePokeZoom() {
                const modal = byId("pokeZoomModal");
                if (modal) modal.classList.add("hidden");
            }


            // ==================== MET COLLECTION ZOOM / LIGHTBOX ====================
            let currentMetZoomList = [];
            let currentMetZoomIndex = -1;

            function getVisibleMetList() {
                const list = Array.isArray(gameData.metCollection) ? gameData.metCollection : [];
                return list.filter(function (a) {
                    return metCategoryFilterVal === "all" || a.categoryKey === metCategoryFilterVal;
                });
            }

            function renderMetZoomAtIndex(idx) {
                const list = currentMetZoomList;
                if (!list || list.length === 0) return;
                if (idx < 0) idx = list.length - 1;
                if (idx >= list.length) idx = 0;
                currentMetZoomIndex = idx;

                const a = list[idx];
                if (byId("metZoomName")) byId("metZoomName").textContent = a.title || "Artefakt";
                if (byId("metZoomMeta")) {
                    const parts = [a.categoryLabel || "Schatzkammer", a.artistDisplayName || ""].filter(Boolean);
                    if (a.objectDate) parts.push(a.objectDate);
                    byId("metZoomMeta").textContent = parts.join(" • ");
                }
                if (byId("metZoomImg")) byId("metZoomImg").src = a.imageLarge || a.image || "";
                if (byId("metZoomCount")) byId("metZoomCount").textContent = "Anzahl: " + (a.count || 1) + (list.length > 1 ? "  •  " + (idx + 1) + " / " + list.length : "");
                if (byId("metZoomDate")) byId("metZoomDate").textContent = a.date ? ("Entdeckt: " + formatDeDate(a.date)) : "";
                const factsWrap = byId("metZoomFactsWrap");
                const factsList = byId("metZoomFactsList");
                const facts = Array.isArray(a.facts) ? a.facts.filter(Boolean) : [];
                if (factsWrap && factsList) {
                    if (facts.length > 0) {
                        factsList.innerHTML = facts.slice(0, 3).map(function (f) {
                            return "<li>" + escapeHtml(f) + "</li>";
                        }).join("");
                        factsWrap.classList.remove("hidden");
                    } else {
                        factsList.innerHTML = "";
                        factsWrap.classList.add("hidden");
                    }
                }
                const link = byId("metZoomLink");
                if (link) {
                    if (a.objectURL) {
                        link.href = a.objectURL;
                        link.classList.remove("hidden");
                    } else {
                        link.classList.add("hidden");
                    }
                }

                const prevBtn = byId("prevMetZoomBtn");
                const nextBtn = byId("nextMetZoomBtn");
                if (prevBtn && nextBtn) {
                    if (list.length > 1) {
                        prevBtn.classList.remove("hidden");
                        nextBtn.classList.remove("hidden");
                    } else {
                        prevBtn.classList.add("hidden");
                        nextBtn.classList.add("hidden");
                    }
                }
            }

            function openMetZoom(objectID) {
                const modal = byId("metZoomModal");
                if (!modal) return;
                const list = getVisibleMetList();
                if (!list.length) return;
                const idx = list.findIndex(function (a) { return String(a.objectID) === String(objectID); });
                currentMetZoomList = list;
                renderMetZoomAtIndex(idx >= 0 ? idx : 0);
                modal.classList.remove("hidden");
            }

            function closeMetZoom() {
                const modal = byId("metZoomModal");
                if (modal) modal.classList.add("hidden");
            }

            function setDexSubTab(tab) {
                activeDexSubTab = tab;
                const inactiveCls = "py-2.5 rounded-xl text-xs font-extrabold bg-slate-900 border border-slate-700 text-slate-200 transition cursor-pointer";
                if (byId("subTabDexBtn")) byId("subTabDexBtn").className = tab === "dex" ? "py-2.5 rounded-xl text-xs font-extrabold bg-emerald-500 text-slate-950 transition cursor-pointer" : inactiveCls;
                if (byId("subTabCardsBtn")) byId("subTabCardsBtn").className = tab === "cards" ? "py-2.5 rounded-xl text-xs font-extrabold bg-amber-500 text-slate-950 transition cursor-pointer" : inactiveCls;
                if (byId("subTabMetBtn")) byId("subTabMetBtn").className = tab === "met" ? "py-2.5 rounded-xl text-xs font-extrabold bg-amber-500 text-slate-950 transition cursor-pointer" : inactiveCls;
                if (byId("subTabAmiiboBtn")) byId("subTabAmiiboBtn").className = tab === "amiibo" ? "py-2.5 rounded-xl text-xs font-extrabold bg-rose-500 text-slate-950 transition cursor-pointer" : inactiveCls;
                if (byId("subTabWpMuseumBtn")) byId("subTabWpMuseumBtn").className = tab === "wpmuseum" ? "py-2.5 rounded-xl text-xs font-extrabold bg-cyan-500 text-slate-950 transition cursor-pointer" : inactiveCls;

                if (byId("pokedexSubSection")) byId("pokedexSubSection").classList.toggle("hidden", tab !== "dex");
                if (byId("cardsSubSection")) byId("cardsSubSection").classList.toggle("hidden", tab !== "cards");
                if (byId("metSubSection")) byId("metSubSection").classList.toggle("hidden", tab !== "met");
                if (byId("amiiboSubSection")) byId("amiiboSubSection").classList.toggle("hidden", tab !== "amiibo");
                if (byId("wpMuseumSubSection")) byId("wpMuseumSubSection").classList.toggle("hidden", tab !== "wpmuseum");

                if (tab === "met") { renderMetCollection(); preloadAllCollectionCatalogs(); }
                if (tab === "amiibo") {
                    renderAmiiboCollection();
                    loadAmiiboCatalog().then(function () { renderAmiiboCollection(); }).catch(function () {});
                }
                if (tab === "wpmuseum") {
                    renderWpMuseum();
                    loadWpMuseumCatalog().then(function () {
                        hydrateFactsIntoCollections();
                        renderWpMuseum();
                    }).catch(function () {});
                }
            }

            function bindEvents() {
                if (byId("subTabDexBtn")) byId("subTabDexBtn").addEventListener("click", function () { setDexSubTab("dex"); });
                if (byId("subTabCardsBtn")) byId("subTabCardsBtn").addEventListener("click", function () { setDexSubTab("cards"); });
                if (byId("subTabMetBtn")) byId("subTabMetBtn").addEventListener("click", function () { setDexSubTab("met"); });
                if (byId("subTabAmiiboBtn")) byId("subTabAmiiboBtn").addEventListener("click", function () { setDexSubTab("amiibo"); });
                if (byId("headerAmiiboPacksBtn")) byId("headerAmiiboPacksBtn").addEventListener("click", function () {
                    activeTab = "pokedex";
                    renderTabs();
                    setDexSubTab("amiibo");
                });
                if (byId("drawMetBtn")) byId("drawMetBtn").addEventListener("click", openMetPack);
                if (byId("metCategoryFilter")) byId("metCategoryFilter").addEventListener("change", function () {
                    metCategoryFilterVal = this.value || "all";
                    renderMetCollection();
                });
                if (byId("metSortFilter")) byId("metSortFilter").addEventListener("change", function () {
                    metSortVal = this.value || "newest";
                    renderMetCollection();
                });
                if (byId("drawAmiiboBtn")) byId("drawAmiiboBtn").addEventListener("click", openAmiiboPack);
                if (byId("amiiboSeriesFilter")) byId("amiiboSeriesFilter").addEventListener("change", function () {
                    amiiboSeriesFilterVal = this.value || "all";
                    renderAmiiboCollection();
                });
                if (byId("closeAmiiboZoomBtn")) byId("closeAmiiboZoomBtn").addEventListener("click", closeAmiiboZoom);
                if (byId("prevAmiiboZoomBtn")) byId("prevAmiiboZoomBtn").addEventListener("click", function () { renderAmiiboZoomAtIndex(currentAmiiboZoomIndex - 1); });
                if (byId("nextAmiiboZoomBtn")) byId("nextAmiiboZoomBtn").addEventListener("click", function () { renderAmiiboZoomAtIndex(currentAmiiboZoomIndex + 1); });
                if (byId("amiiboZoomModal")) byId("amiiboZoomModal").addEventListener("click", function (e) { if (e.target === byId("amiiboZoomModal")) closeAmiiboZoom(); });
                if (byId("closeMetZoomBtn")) byId("closeMetZoomBtn").addEventListener("click", closeMetZoom);
                if (byId("prevMetZoomBtn")) byId("prevMetZoomBtn").addEventListener("click", function () { renderMetZoomAtIndex(currentMetZoomIndex - 1); });
                if (byId("nextMetZoomBtn")) byId("nextMetZoomBtn").addEventListener("click", function () { renderMetZoomAtIndex(currentMetZoomIndex + 1); });
                if (byId("metZoomModal")) byId("metZoomModal").addEventListener("click", function (e) { if (e.target === byId("metZoomModal")) closeMetZoom(); });
                if (byId("closePokeZoomBtn")) byId("closePokeZoomBtn").addEventListener("click", closePokeZoom);
                if (byId("prevPokeZoomBtn")) byId("prevPokeZoomBtn").addEventListener("click", function () { renderPokeZoomAtIndex(currentPokeZoomIndex - 1); });
                if (byId("nextPokeZoomBtn")) byId("nextPokeZoomBtn").addEventListener("click", function () { renderPokeZoomAtIndex(currentPokeZoomIndex + 1); });
                if (byId("pokeViewArtBtn")) byId("pokeViewArtBtn").addEventListener("click", function () {
                    pokeZoomMode = "art";
                    renderPokeZoomAtIndex(currentPokeZoomIndex);
                });
                if (byId("pokeViewPixelBtn")) byId("pokeViewPixelBtn").addEventListener("click", function () {
                    pokeZoomMode = "pixel";
                    renderPokeZoomAtIndex(currentPokeZoomIndex);
                });
                if (byId("pokeZoomModal")) byId("pokeZoomModal").addEventListener("click", function (e) { if (e.target === byId("pokeZoomModal")) closePokeZoom(); });

                const openBoosterModalFn = function () {
                    updateBoosterCountersUI();
                    if (byId("boosterModal")) byId("boosterModal").classList.remove("hidden");
                };
                if (byId("openBoosterBtn")) byId("openBoosterBtn").addEventListener("click", openBoosterModalFn);
                if (byId("openBoosterFromAlbumBtn")) byId("openBoosterFromAlbumBtn").addEventListener("click", openBoosterModalFn);
                if (byId("closeBoosterModalBtn")) byId("closeBoosterModalBtn").addEventListener("click", function () { byId("boosterModal").classList.add("hidden"); });
                if (byId("closeZoomCardBtn")) byId("closeZoomCardBtn").addEventListener("click", closeTcgCardZoom);
                if (byId("prevZoomCardBtn")) byId("prevZoomCardBtn").addEventListener("click", function () { renderZoomCardAtIndex(currentZoomCardIndex - 1); });
                if (byId("nextZoomCardBtn")) byId("nextZoomCardBtn").addEventListener("click", function () { renderZoomCardAtIndex(currentZoomCardIndex + 1); });
                if (byId("tcgCardZoomModal")) byId("tcgCardZoomModal").addEventListener("click", function (e) { if (e.target === byId("tcgCardZoomModal")) closeTcgCardZoom(); });
                if (byId("boosterModal")) byId("boosterModal").addEventListener("click", function (e) { if (e.target === byId("boosterModal")) byId("boosterModal").classList.add("hidden"); });
                if (byId("drawBoosterPackBtn")) byId("drawBoosterPackBtn").addEventListener("click", openAndDrawBoosterPack);

                document.addEventListener("keydown", function (e) {
                    const cardModal = byId("tcgCardZoomModal");
                    if (cardModal && !cardModal.classList.contains("hidden")) {
                        if (e.key === "ArrowLeft") renderZoomCardAtIndex(currentZoomCardIndex - 1);
                        else if (e.key === "ArrowRight") renderZoomCardAtIndex(currentZoomCardIndex + 1);
                        else if (e.key === "Escape") closeTcgCardZoom();
                        return;
                    }
                    const pokeModal = byId("pokeZoomModal");
                    if (pokeModal && !pokeModal.classList.contains("hidden")) {
                        if (e.key === "ArrowLeft") renderPokeZoomAtIndex(currentPokeZoomIndex - 1);
                        else if (e.key === "ArrowRight") renderPokeZoomAtIndex(currentPokeZoomIndex + 1);
                        else if (e.key === "Escape") closePokeZoom();
                        return;
                    }
                    const metModal = byId("metZoomModal");
                    if (metModal && !metModal.classList.contains("hidden")) {
                        if (e.key === "ArrowLeft") renderMetZoomAtIndex(currentMetZoomIndex - 1);
                        else if (e.key === "ArrowRight") renderMetZoomAtIndex(currentMetZoomIndex + 1);
                        else if (e.key === "Escape") closeMetZoom();
                        return;
                    }
                    const amiiboModal = byId("amiiboZoomModal");
                    if (amiiboModal && !amiiboModal.classList.contains("hidden")) {
                        if (e.key === "ArrowLeft") renderAmiiboZoomAtIndex(currentAmiiboZoomIndex - 1);
                        else if (e.key === "ArrowRight") renderAmiiboZoomAtIndex(currentAmiiboZoomIndex + 1);
                        else if (e.key === "Escape") closeAmiiboZoom();
                    }
                });

                if (byId("cardRaritySelect")) {
                    byId("cardRaritySelect").addEventListener("change", function () {
                        cardRarityFilter = this.value || "all";
                        cardsCurrentPage = 1;
                        renderCardsAlbum();
                    });
                }

                if (byId("sortCardsDexBtn")) {
                    byId("sortCardsDexBtn").addEventListener("click", function () {
                        cardSortByDex = !cardSortByDex;
                        cardsCurrentPage = 1;
                        const btn = byId("sortCardsDexBtn");
                        if (btn) {
                            btn.className = cardSortByDex
                                ? "px-3 py-2 rounded-xl bg-cyan-500 text-slate-950 font-extrabold text-xs transition cursor-pointer"
                                : "px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 hover:border-cyan-400/70 text-slate-200 font-bold text-xs transition cursor-pointer";
                            btn.textContent = cardSortByDex ? "#️⃣ Dex-Nr. aktiv" : "#️⃣ Nach Dex-Nr.";
                        }
                        renderCardsAlbum();
                    });
                }

                if (byId("cardViewModeBtn")) {
                    byId("cardViewModeBtn").addEventListener("click", function () {
                        cardBinderMode = !cardBinderMode;
                        cardsCurrentPage = 1;
                        this.textContent = cardBinderMode ? "▦ 4er-Raster" : "📒 3×3 Binder";
                        renderCardsAlbum();
                    });
                }

                byId("loginForm").addEventListener("submit", async function (e) {
                    e.preventDefault();
                    showAuthMessages("", "");
                    if (!supabaseClient && !initSupabaseClient()) {
                        showAuthMessages("Supabase SDK nicht verfügbar.", "");
                        return;
                    }
                    const email = (byId("loginEmail").value || "").trim();
                    const password = byId("loginPassword").value || "";
                    const btn = byId("loginSubmitBtn");
                    btn.disabled = true;
                    btn.textContent = "Anmelden...";
                    try {
                        const res = await supabaseClient.auth.signInWithPassword({ email: email, password: password });
                        if (res.error) showAuthMessages(res.error.message, "");
                        else if (res.data && res.data.user) await startAuthenticatedSession(res.data.user);
                    } catch (err) {
                        showAuthMessages("Verbindungsfehler.", "");
                    } finally {
                        btn.disabled = false;
                        btn.textContent = "Anmelden";
                    }
                });

                byId("registerBtn").addEventListener("click", async function () {
                    showAuthMessages("", "");
                    if (!supabaseClient && !initSupabaseClient()) return;
                    const email = (byId("loginEmail").value || "").trim();
                    const password = byId("loginPassword").value || "";
                    if (!email || password.length < 6) {
                        showAuthMessages("E-Mail eingeben & Passwort mindestens 6 Zeichen.", "");
                        return;
                    }
                    const res = await supabaseClient.auth.signUp({ email: email, password: password });
                    if (res.error) showAuthMessages(res.error.message, "");
                    else if (res.data && res.data.session && res.data.user) await startAuthenticatedSession(res.data.user);
                    else showAuthMessages("", "Konto erstellt! Bitte E-Mail bestätigen.");
                });

                byId("logoutBtn").addEventListener("click", handleLogout);
                byId("syncTabLogoutBtn").addEventListener("click", handleLogout);

                document.querySelectorAll(".tab-btn").forEach(function (btn) {
                    btn.addEventListener("click", function () {
                        activeTab = btn.getAttribute("data-tab") || "tasks";
                        renderTabs();
                        if (activeTab === "steps") renderStepsPanel();
                        if (activeTab === "album") renderAlbum();
                        if (activeTab === "pokedex") renderPokedex();
                    });
                });

                document.querySelectorAll(".poke-gen-btn").forEach(function (btn) {
                    btn.addEventListener("click", function () {
                        pokeGenFilter = btn.getAttribute("data-poke-gen") || "all";
                        pokeBinderPage = 1;
                        renderPokedex();
                    });
                });

                if (byId("pokeSearchInput")) {
                    byId("pokeSearchInput").addEventListener("input", function () {
                        pokeSearchQuery = this.value || "";
                        pokeBinderPage = 1;
                        renderPokedex();
                    });
                }

                if (byId("pokeTypeFilter")) {
                    byId("pokeTypeFilter").addEventListener("change", function () {
                        pokeTypeFilterVal = this.value || "all";
                        pokeBinderPage = 1;
                        renderPokedex();
                    });
                }

                if (byId("pokeViewModeBtn")) {
                    byId("pokeViewModeBtn").addEventListener("click", function () {
                        pokeBinderMode = !pokeBinderMode;
                        pokeBinderPage = 1;
                        this.textContent = pokeBinderMode ? "▦ 4er-Raster" : "📒 3×3 Binder";
                        renderPokedex();
                    });
                }

                const tiltWrap = byId("pokeZoomTiltWrap");
                const tiltCard = byId("pokeZoomTiltCard");
                if (tiltWrap && tiltCard) {
                    tiltWrap.addEventListener("mousemove", function (e) {
                        const rect = tiltWrap.getBoundingClientRect();
                        const x = (e.clientX - rect.left) / rect.width - 0.5;
                        const y = (e.clientY - rect.top) / rect.height - 0.5;
                        tiltCard.style.transform = "rotateY(" + (x * 24) + "deg) rotateX(" + (-y * 24) + "deg) scale(1.04)";
                    });
                    tiltWrap.addEventListener("mouseleave", function () {
                        tiltCard.style.transform = "rotateY(0deg) rotateX(0deg) scale(1)";
                    });
                }

                document.querySelectorAll(".poke-filter-btn").forEach(function (btn) {
                    btn.addEventListener("click", function () {
                        pokeFilter = btn.getAttribute("data-poke-filter") || "all";
                        pokeBinderPage = 1;
                        document.querySelectorAll(".poke-filter-btn").forEach(function (b) {
                            const f = b.getAttribute("data-poke-filter");
                            b.className = f === pokeFilter
                                ? "poke-filter-btn px-3 py-1.5 rounded-xl text-xs font-bold bg-emerald-500 text-slate-950 transition cursor-pointer"
                                : "poke-filter-btn px-3 py-1.5 rounded-xl text-xs font-bold bg-slate-950 text-slate-200 border border-slate-700 transition cursor-pointer";
                        });
                        renderPokedex();
                    });
                });

                document.querySelectorAll(".filter-btn").forEach(function (btn) {
                    btn.addEventListener("click", function () {
                        taskCategoryFilter = btn.getAttribute("data-filter") || "all";
                        renderTasksAndRings();
                    });
                });

                document.querySelectorAll(".album-filter-btn").forEach(function (btn) {
                    btn.addEventListener("click", function () {
                        albumFilter = btn.getAttribute("data-album-filter") || "all";
                        renderAlbum();
                    });
                });

                byId("closeBadgeModalBtn").addEventListener("click", closeBadgeModal);
                byId("badgeDetailModal").addEventListener("click", function (e) {
                    if (e.target === byId("badgeDetailModal")) closeBadgeModal();
                });

                byId("claimWeeklyChestBtn").addEventListener("click", claimWeeklyChest);
                byId("shuffleMemoryBtn").addEventListener("click", function () {
                    randomMemoryPointer += 1;
                    renderRandomMemoryCard();
                });

                byId("quickStepsGoalBtn").addEventListener("click", function () { addQuickStepsToday(8000, false); });
                byId("quickStepsPlus1kBtn").addEventListener("click", function () { addQuickStepsToday(1000, false); });
                byId("quickWalkingPadBtn").addEventListener("click", function () { addQuickStepsToday(3500, 30); });
                byId("quickWalkingPad60Btn").addEventListener("click", function () { addQuickStepsToday(7000, 60); });

                byId("toggleNewTaskFormBtn").addEventListener("click", function () {
                    const form = byId("newTaskForm");
                    const isHidden = form.classList.contains("hidden");
                    resetTaskForm();
                    if (isHidden) form.classList.remove("hidden");
                });
                byId("cancelNewTaskBtn").addEventListener("click", function () {
                    resetTaskForm();
                });
                byId("newTaskForm").addEventListener("submit", addCustomTask);
                byId("stepsLogForm").addEventListener("submit", handleSaveStepLog);

                byId("shuffleAnchorBtn").addEventListener("click", function () {
                    currentAnchorIndex += 1;
                    renderJournal();
                });
                byId("toggleAnchorFormBtn").addEventListener("click", function () {
                    byId("newAnchorForm").classList.toggle("hidden");
                });
                byId("newAnchorForm").addEventListener("submit", handleAddPerspectiveAnchor);
                byId("journalForm").addEventListener("submit", handleSaveJournalEntry);

                byId("vaultForm").addEventListener("submit", handleSaveVault);
                byId("toggleVaultArchiveBtn").addEventListener("click", function () {
                    isVaultOpen = !isVaultOpen;
                    renderVault();
                });
                byId("memoryForm").addEventListener("submit", handleSaveMemory);

                byId("manualSyncBtn").addEventListener("click", async function () {
                    await persistToSupabaseNow();
                    showToast("Mit Supabase synchronisiert!", "success");
                });
                byId("downloadBackupBtn").addEventListener("click", downloadBackupJson);
                byId("uploadBackupInput").addEventListener("change", handleUploadBackup);
                byId("toggleSupabaseConfigBtn").addEventListener("click", function () {
                    byId("supabaseConfigForm").classList.toggle("hidden");
                });
                byId("supabaseConfigForm").addEventListener("submit", function (e) {
                    e.preventDefault();
                    const url = (byId("cfgSupabaseUrl").value || "").trim();
                    const key = (byId("cfgSupabaseKey").value || "").trim();
                    if (url && key) {
                        localStorage.setItem(CFG_STORAGE_KEY, JSON.stringify({ url: url, key: key }));
                        initSupabaseClient();
                        showToast("Konfiguration gespeichert.", "success");
                    }
                });
                byId("resetSupabaseConfigBtn").addEventListener("click", function () {
                    localStorage.removeItem(CFG_STORAGE_KEY);
                    initSupabaseClient();
                    showToast("Standard-Konfiguration geladen.", "info");
                });
            }

            async function bootstrap() {
                bindEvents();
                if (!initSupabaseClient()) return;
                try {
                    const res = await supabaseClient.auth.getSession();
                    if (res.data && res.data.session && res.data.session.user) {
                        await startAuthenticatedSession(res.data.session.user);
                    }
                } catch (e) {}
            }

            if (document.readyState === "loading") {
                document.addEventListener("DOMContentLoaded", bootstrap);
            } else {
                bootstrap();
            }
    
        // ==================== HÖHENMETER & GIPFEL-VISUALISIERUNG ====================
        const ELEVATION_PEAKS = [
            { name: "Feldberg", hm: 1493 },
            { name: "Zugspitze", hm: 2962 },
            { name: "Mont Blanc", hm: 4808 },
            { name: "Kilimandscharo", hm: 5895 },
            { name: "Mount Everest", hm: 8848 },
            { name: "Olympus Mons", hm: 21229 }
        ];

        function renderElevationStats() {
            const hm = Math.max(0, Math.round(Number(gameData && gameData.totalElevationHm) || 0));
            const wpStreak = computeWalkingPadStreak();
            const wpStreakEl = document.getElementById("wpStreakBadge");
            if (wpStreakEl) {
                wpStreakEl.textContent = "🔥 " + wpStreak + "d WP-Streak";
            }

            const badge = document.getElementById("totalElevationBadge");
            if (badge) badge.textContent = (typeof formatNumberDe === "function" ? formatNumberDe(hm) : hm) + " hm";

            let nextPeak = ELEVATION_PEAKS.find(function (p) { return hm < p.hm; }) || ELEVATION_PEAKS[ELEVATION_PEAKS.length - 1];
            const pct = Math.min(100, Math.round((hm / nextPeak.hm) * 100));
            const lbl = document.getElementById("elevationNextPeakLabel");
            if (lbl) {
                const pStr = typeof formatNumberDe === "function" ? formatNumberDe(nextPeak.hm) : nextPeak.hm;
                lbl.textContent = hm >= nextPeak.hm
                    ? ("🏆 " + nextPeak.name + " (" + pStr + " hm) erklommen!")
                    : ("Nächster Gipfel: " + nextPeak.name + " (" + pStr + " hm)");
            }
            const pctEl = document.getElementById("elevationNextPeakPct");
            if (pctEl) pctEl.textContent = pct + " %";

            const maxScale = 8848;
            const ratio = Math.min(1, hm / maxScale);
            const clipX = Math.round(ratio * 400);
            const clipRect = document.getElementById("elevClipRect");
            if (clipRect) clipRect.setAttribute("width", String(clipX));
            const dot = document.getElementById("elevMarkerDot");
            if (dot) {
                dot.setAttribute("cx", String(clipX));
                dot.setAttribute("cy", String(Math.round(95 - (ratio * 80))));
            }
        }

        // ==================== WALKING-PAD MUSEUM (120 KARTEN) ====================
        let wpMuseumCatalogCache = null;
        let wpMuseumCategoryFilterVal = "all";
        let wpMuseumSearchQuery = "";
        let wpMuseumRarityFilterVal = "all";
        let wpMuseumOwnedFilterVal = "owned";

        async function loadWpMuseumCatalog() {
            if (Array.isArray(wpMuseumCatalogCache) && wpMuseumCatalogCache.length > 0) return wpMuseumCatalogCache;
            const res = await fetch("./collection/wp_museum_wiki.json");
            if (!res.ok) throw new Error("collection/wp_museum_wiki.json konnte nicht geladen werden (HTTP " + res.status + ")");
            const data = await res.json();
            
            wpMuseumCatalogCache = (Array.isArray(data) ? data : []).map(function (item) {
                const rawImg = String(item.image || item.img || "");
                const fixedImg = rawImg.startsWith("./wp_museum/")
                    ? rawImg.replace("./wp_museum/", "./collection/wp_museum/")
                    : rawImg;
                return Object.assign({}, item, {
                    image: fixedImg,
                    img: fixedImg
                });
            });
            return wpMuseumCatalogCache;
        }

        function grantWpMuseumPack(amount, reason) {
            const add = Math.max(1, Number(amount) || 1);
            gameData.unopenedWpMuseumPacks = (Number(gameData.unopenedWpMuseumPacks) || 0) + add;
            if (typeof showToast === "function") showToast("🏃 +" + add + " WP-Museum-Pack (" + reason + ")!", "success");
            renderWpMuseum();
            scheduleCloudSave();
        }

        async function openWpMuseumPack() {
            const packs = Number(gameData.unopenedWpMuseumPacks) || 0;
            if (packs <= 0) {
                if (typeof showToast === "function") showToast("Kein WP-Pack verfügbar – absolviere eine Walking-Pad-Session!", "info");
                return;
            }
            try {
                const pool = await loadWpMuseumCatalog();
                if (!pool.length) return;
                const filtered = wpMuseumCategoryFilterVal === "all" ? pool : pool.filter(function (c) { return c.category === wpMuseumCategoryFilterVal; });
                const source = filtered.length ? filtered : pool;
                const pick = source[Math.floor(Math.random() * source.length)];

                gameData.unopenedWpMuseumPacks = Math.max(0, packs - 1);
                if (!Array.isArray(gameData.wpMuseumCollection)) gameData.wpMuseumCollection = [];
                const existing = gameData.wpMuseumCollection.find(function (c) { return String(c.id) === String(pick.id); });

                if (existing) {
                    existing.count = (existing.count || 1) + 1;
                    gameData.xp = (Number(gameData.xp) || 0) + 25;
                    gameData.duplicateDust = (Number(gameData.duplicateDust) || 0) + 10;
                    if (typeof showToast === "function") showToast("♻️ Duplikat: " + pick.name + " (+25 XP • +10 Staub)", "info");
                } else {
                    gameData.wpMuseumCollection.unshift({
                        id: pick.id,
                        name: pick.name || "Unbenannt",
                        category: pick.category || "WP-Museum",
                        rarity: pick.rarity || "Common",
                        region: pick.region || "",
                        flag: pick.flag || "",
                        stat1_label: pick.stat1_label || "",
                        stat1_value: pick.stat1_value || "",
                        stat2_label: pick.stat2_label || "",
                        stat2_value: pick.stat2_value || "",
                        stat3_label: pick.stat3_label || "",
                        stat3_value: pick.stat3_value || "",
                        wiki_url: pick.wiki_url || "",
                        img: pick.img || pick.image || "",
                        image: pick.image || pick.img || "",
                        desc: pick.desc || "",
                        facts: Array.isArray(pick.facts) ? pick.facts.slice(0, 3) : [],
                        count: 1,
                        date: getTodayIso(),
                        unlockedAt: new Date().toISOString()
                    });
                    if (typeof showToast === "function") showToast("🎉 Neu im WP-Museum: " + pick.name + "!", "success");
                }
                renderWpMuseum();
                renderHeaderAndStats();
                scheduleCloudSave();
            } catch (err) {
                if (typeof showToast === "function") showToast("Fehler beim Laden von wp_museum_wiki.json", "error");
            }
        }

        function openWpMuseumZoom(cardId) {
            const modal = byId("metZoomModal");
            if (!modal) return;
            const col = Array.isArray(gameData.wpMuseumCollection) ? gameData.wpMuseumCollection : [];
            const filtered = wpMuseumCategoryFilterVal === "all" ? col : col.filter(function (c) { return c.category === wpMuseumCategoryFilterVal; });
            if (!filtered.length) return;

            const idx = filtered.findIndex(function (c) { return String(c.id) === String(cardId); });
            currentMetZoomList = filtered.map(function (c) {
                return {
                    objectID: c.id,
                    title: (c.flag ? c.flag + " " : "") + (c.name || "Karte"),
                    categoryLabel: c.category || "WP-Museum",
                    artistDisplayName: c.region || "",
                    objectDate: [c.stat1_value, c.stat2_value].filter(Boolean).join(" • ") || c.desc || "",
                    imageLarge: c.image || c.img || "",
                    image: c.img || c.image || "",
                    count: c.count || 1,
                    date: c.date || (c.unlockedAt ? c.unlockedAt.slice(0, 10) : ""),
                    objectURL: c.wiki_url || "",
                    facts: Array.isArray(c.facts) ? c.facts.slice(0, 3) : []
                };
            });
            renderMetZoomAtIndex(idx >= 0 ? idx : 0);
            modal.classList.remove("hidden");
        }

        function renderWpMuseum() {
            const grid = document.getElementById("wpMuseumGrid");
            const badge = document.getElementById("wpMuseumCounterBadge");
            const drawBtn = document.getElementById("drawWpMuseumBtn");
            const col = Array.isArray(gameData && gameData.wpMuseumCollection) ? gameData.wpMuseumCollection : [];
            const packs = Number(gameData && gameData.unopenedWpMuseumPacks) || 0;

            if (badge) badge.textContent = col.length + " / 120 Karten";
            if (drawBtn) {
                drawBtn.disabled = packs <= 0;
                drawBtn.textContent = packs > 0 ? ("🎁 WP-Pack öffnen (" + packs + ")") : "🔒 Packs (0)";
            }
            if (!grid) return;
            grid.innerHTML = "";

            const qWp = String(wpMuseumSearchQuery || "").trim().toLowerCase();
            let wpSource = col.map(function (c) { return Object.assign({}, c, { _isMissing: false }); });
            if ((wpMuseumOwnedFilterVal === "all" || wpMuseumOwnedFilterVal === "missing") && Array.isArray(wpMuseumCatalogCache)) {
                const ownedWpIds = {};
                col.forEach(function (c) { ownedWpIds[String(c.id)] = true; });
                wpMuseumCatalogCache.forEach(function (c) {
                    if (!ownedWpIds[String(c.id)]) wpSource.push(Object.assign({}, c, { count: 0, _isMissing: true }));
                });
            }
            const filtered = wpSource.filter(function (c) {
                if (wpMuseumCategoryFilterVal !== "all" && c.category !== wpMuseumCategoryFilterVal) return false;
                if (wpMuseumRarityFilterVal !== "all" && String(c.rarity || "common").toLowerCase() !== wpMuseumRarityFilterVal) return false;
                if (wpMuseumOwnedFilterVal === "owned" && c._isMissing) return false;
                if (wpMuseumOwnedFilterVal === "missing" && !c._isMissing) return false;
                if (wpMuseumOwnedFilterVal === "duplicates" && (c._isMissing || (c.count || 1) < 2)) return false;
                if (qWp) {
                    const hay = (String(c.name || "") + " " + String(c.region || "") + " " + String(c.category || "")).toLowerCase();
                    if (hay.indexOf(qWp) < 0) return false;
                }
                return true;
            });
            if (filtered.length === 0) {
                grid.innerHTML = '<p class="col-span-full text-xs text-slate-500 text-center py-8">Noch keine Karten in dieser Kategorie freigeschaltet. Absolviere eine Walking-Pad-Session für Packs!</p>';
                return;
            }

            filtered.forEach(function (c) {
                const rarity = String(c.rarity || "Common").toLowerCase();
                const isHolo = rarity === "legendary";
                const titleWithFlag = (c.flag ? c.flag + " " : "") + (c.name || "Karte");
                const statParts = [c.stat1_value, c.stat2_value, c.region].filter(Boolean).slice(0, 3).join(" | ");

                const el = document.createElement("button");
                el.type = "button";
                el.className = "col-card rarity-" + rarity + (c._isMissing ? " is-missing" : " cursor-pointer transition transform hover:scale-[1.02]");
                if (!c._isMissing) {
                    el.addEventListener("click", function () { openWpMuseumZoom(c.id); });
                }
                el.innerHTML = buildCollectionCardHtml({
                    title: titleWithFlag,
                    subtitle: c.category || "WP-Museum",
                    badge: c.rarity || "Common",
                    rarity: rarity,
                    image: c.image || c.img || "",
                    footer: statParts || c.desc || "WP-Museum",
                    count: c.count || 1,
                    isMissing: Boolean(c._isMissing)
                });

                grid.appendChild(el);
            });
        }

        // ==================== HEADER PACKS, BEGLEITER, BOTTOM-NAV & UNIFIED BINDINGS ====================
        function getTotalUnopenedPacks() {
            return (Number(gameData.unopenedBoosters) || 0) +
                (Number(gameData.unopenedMetPacks) || 0) +
                (Number(gameData.unopenedAmiiboPacks) || 0) +
                (Number(gameData.unopenedWpMuseumPacks) || 0);
        }

        function updateHeaderPacksAndCompanions() {
            const total = getTotalUnopenedPacks();
            if (byId("headerTotalPacksCount")) byId("headerTotalPacksCount").textContent = String(total);
            const bar = byId("headerCompanionsBar");
            if (bar) {
                const pins = Array.isArray(gameData.pinnedCompanions) ? gameData.pinnedCompanions : [];
                const todayEntry = (gameData.stepLogs || []).find(function (l) { return l.date === getTodayIso(); });
                const celebrate = todayEntry && (Number(todayEntry.steps) || 0) >= 8000;
                const caughtMap = getCaughtPokemonMap();
                bar.innerHTML = "";
                pins.slice(0, 3).forEach(function (id) {
                    const entry = caughtMap[id];
                    if (!entry) return;
                    const img = document.createElement("img");
                    img.src = getPokemonSpriteUrl(id, Boolean(entry.shiny));
                    img.alt = getPokemonNameDe(id);
                    img.title = getPokemonNameDe(id) + (celebrate ? " feiert dein Tagesziel! 🎉" : "");
                    img.className = "w-7 h-7 object-contain cursor-pointer " + (celebrate ? "companion-celebrate" : "");
                    img.style.imageRendering = "pixelated";
                    img.addEventListener("click", function () { openPokeZoom(id); });
                    bar.appendChild(img);
                });
            }
        }

        function syncMobileBottomNav() {
            document.querySelectorAll(".mobile-tab-btn").forEach(function (btn) {
                const t = btn.getAttribute("data-mobile-tab");
                if (t === activeTab) {
                    btn.classList.add("text-emerald-400", "bg-emerald-500/10");
                    btn.classList.remove("text-slate-300");
                } else {
                    btn.classList.remove("text-emerald-400", "bg-emerald-500/10");
                    btn.classList.add("text-slate-300");
                }
            });
        }

        function renderAllPacksModal() {
            const grid = byId("allPacksSummaryGrid");
            if (!grid) return;
            const b = Number(gameData.unopenedBoosters) || 0;
            const m = Number(gameData.unopenedMetPacks) || 0;
            const a = Number(gameData.unopenedAmiiboPacks) || 0;
            const w = Number(gameData.unopenedWpMuseumPacks) || 0;
            grid.innerHTML =
                '<div class="bg-slate-950 border border-amber-500/30 rounded-xl p-2.5 flex justify-between"><span>🎴 TCG-Booster</span><span class="font-extrabold text-amber-300">' + b + '</span></div>' +
                '<div class="bg-slate-950 border border-emerald-500/30 rounded-xl p-2.5 flex justify-between"><span>🏛️ Schatzkammer</span><span class="font-extrabold text-emerald-300">' + m + '</span></div>' +
                '<div class="bg-slate-950 border border-rose-500/30 rounded-xl p-2.5 flex justify-between"><span>🎮 Amiibo</span><span class="font-extrabold text-rose-300">' + a + '</span></div>' +
                '<div class="bg-slate-950 border border-cyan-500/30 rounded-xl p-2.5 flex justify-between"><span>🏃 WP-Museum</span><span class="font-extrabold text-cyan-300">' + w + '</span></div>';
            const btn = byId("openAllPacksActionBtn");
            if (btn) btn.disabled = (b + m + a + w) <= 0;
        }

        async function openAllPacksBatch() {
            const btn = byId("openAllPacksActionBtn");
            const resList = byId("allPacksResultsList");
            if (btn) { btn.disabled = true; btn.textContent = "⏳ Öffne Packs..."; }
            const results = [];
            try {
                while ((Number(gameData.unopenedMetPacks) || 0) > 0) {
                    await openMetPack();
                    results.push("🏛️ 1× Schatzkammer-Pack (3 Karten) geöffnet");
                }
                while ((Number(gameData.unopenedAmiiboPacks) || 0) > 0) {
                    await openAmiiboPack();
                    results.push("🎮 1× Amiibo-Pack geöffnet");
                }
                while ((Number(gameData.unopenedWpMuseumPacks) || 0) > 0) {
                    await openWpMuseumPack();
                    results.push("🏃 1× WP-Museum-Pack geöffnet");
                }
                while ((Number(gameData.unopenedBoosters) || 0) > 0) {
                    await openAndDrawBoosterPack();
                    results.push("🎴 1× TCG-Booster (3 Karten) geöffnet");
                }
                if (resList) {
                    resList.classList.remove("hidden");
                    resList.innerHTML = results.length
                        ? results.map(function (r) { return '<p class="text-slate-200">' + r + '</p>'; }).join("")
                        : '<p class="text-slate-400">Keine offenen Packs vorhanden.</p>';
                }
            } finally {
                if (btn) { btn.textContent = "✨ Alle Packs öffnen"; }
                renderAllPacksModal();
                renderAll();
            }
        }

        function jumpToWeeklySummary() {
            activeTab = "tasks";
            renderTabs();
            const card = byId("weeklySummaryCard");
            if (card) card.scrollIntoView({ behavior: "smooth", block: "center" });
        }

        (function initNewFeatures() {
            if (byId("subTabWpMuseumBtn")) {
                byId("subTabWpMuseumBtn").addEventListener("click", function () { setDexSubTab("wpmuseum"); });
            }
            if (byId("headerShieldBadge")) byId("headerShieldBadge").addEventListener("click", jumpToWeeklySummary);
            if (byId("headerStreakBtn")) byId("headerStreakBtn").addEventListener("click", jumpToWeeklySummary);

            if (byId("openAllPacksBtn")) {
                byId("openAllPacksBtn").addEventListener("click", function () {
                    const rl = byId("allPacksResultsList");
                    if (rl) rl.classList.add("hidden");
                    renderAllPacksModal();
                    if (byId("allPacksModal")) byId("allPacksModal").classList.remove("hidden");
                });
            }
            if (byId("closeAllPacksModalBtn")) byId("closeAllPacksModalBtn").addEventListener("click", function () { byId("allPacksModal").classList.add("hidden"); });
            if (byId("closeAllPacksCancelBtn")) byId("closeAllPacksCancelBtn").addEventListener("click", function () { byId("allPacksModal").classList.add("hidden"); });
            if (byId("openAllPacksActionBtn")) byId("openAllPacksActionBtn").addEventListener("click", openAllPacksBatch);

            // Mobile Bottom Navigation
            document.querySelectorAll(".mobile-tab-btn").forEach(function (btn) {
                btn.addEventListener("click", function () {
                    activeTab = btn.getAttribute("data-mobile-tab") || "tasks";
                    if (byId("mobileMoreMenu")) byId("mobileMoreMenu").classList.add("hidden");
                    renderTabs();
                    syncMobileBottomNav();
                    if (activeTab === "steps") renderStepsPanel();
                    if (activeTab === "album") renderAlbum();
                    if (activeTab === "pokedex") renderPokedex();
                });
            });
            if (byId("mobileMoreBtn")) {
                byId("mobileMoreBtn").addEventListener("click", function () {
                    if (byId("mobileMoreMenu")) byId("mobileMoreMenu").classList.toggle("hidden");
                });
            }

            // Album "Fast geschafft"
            if (byId("albumSortAlmostBtn")) {
                byId("albumSortAlmostBtn").addEventListener("click", function () {
                    albumSortAlmostDone = !albumSortAlmostDone;
                    this.className = albumSortAlmostDone
                        ? "px-3 py-1.5 rounded-xl text-xs font-extrabold bg-emerald-500 text-slate-950 transition cursor-pointer"
                        : "px-3 py-1.5 rounded-xl text-xs font-bold bg-slate-950 text-emerald-300 border border-emerald-500/40 hover:border-emerald-400 transition cursor-pointer";
                    renderAlbum();
                });
            }

            // TCG Search (before pagination!), Top-Pulls, Duplicates, Dust Crafting
            if (byId("cardSearchInput")) {
                byId("cardSearchInput").addEventListener("input", function () {
                    cardSearchQuery = this.value || "";
                    cardsCurrentPage = 1;
                    renderCardsAlbum();
                });
            }
            if (byId("cardTopPullsBtn")) {
                byId("cardTopPullsBtn").addEventListener("click", function () {
                    cardTopPullsOnly = !cardTopPullsOnly;
                    cardsCurrentPage = 1;
                    this.className = cardTopPullsOnly
                        ? "px-3 py-2 rounded-xl bg-amber-400 text-slate-950 font-extrabold text-xs transition cursor-pointer"
                        : "px-3 py-2 rounded-xl bg-slate-950 border border-amber-400/50 text-amber-200 font-bold text-xs transition cursor-pointer";
                    renderCardsAlbum();
                });
            }
            if (byId("cardDupFilterBtn")) {
                byId("cardDupFilterBtn").addEventListener("click", function () {
                    cardDuplicatesOnly = !cardDuplicatesOnly;
                    cardsCurrentPage = 1;
                    this.className = cardDuplicatesOnly
                        ? "px-3 py-2 rounded-xl bg-cyan-500 text-slate-950 font-extrabold text-xs transition cursor-pointer"
                        : "px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-slate-200 font-bold text-xs transition cursor-pointer";
                    renderCardsAlbum();
                });
            }
            if (byId("craftTcgPackBtn")) {
                byId("craftTcgPackBtn").addEventListener("click", function () {
                    const dust = Number(gameData.duplicateDust) || 0;
                    if (dust < 50) {
                        showToast("Noch " + (50 - dust) + " Duplikat-Staub nötig (50 Staub = 1 TCG-Booster).", "info");
                        return;
                    }
                    gameData.duplicateDust = dust - 50;
                    grantBooster(1, "Staub-Crafting");
                    renderAll();
                    scheduleCloudSave();
                });
            }

            // Met search/rarity/owned filters
            if (byId("metSearchInput")) byId("metSearchInput").addEventListener("input", function () { metSearchQuery = this.value || ""; renderMetCollection(); });
            if (byId("metRarityFilter")) byId("metRarityFilter").addEventListener("change", function () { metRarityFilterVal = this.value || "all"; renderMetCollection(); });
            if (byId("metOwnedFilter")) byId("metOwnedFilter").addEventListener("change", function () {
                metOwnedFilterVal = this.value || "owned";
                if (metOwnedFilterVal === "all" || metOwnedFilterVal === "missing") preloadAllCollectionCatalogs();
                renderMetCollection();
            });

            // Amiibo owned filter
            if (byId("amiiboOwnedFilter")) byId("amiiboOwnedFilter").addEventListener("change", function () {
                amiiboOwnedFilterVal = this.value || "owned";
                if (amiiboOwnedFilterVal === "all" || amiiboOwnedFilterVal === "missing") {
                    loadAmiiboCatalog().then(renderAmiiboCollection).catch(function () {});
                }
                renderAmiiboCollection();
            });

            // WP-Museum filters
            if (byId("wpMuseumCategoryFilter")) byId("wpMuseumCategoryFilter").addEventListener("change", function () { wpMuseumCategoryFilterVal = this.value; renderWpMuseum(); });
            if (byId("wpMuseumSearchInput")) byId("wpMuseumSearchInput").addEventListener("input", function () { wpMuseumSearchQuery = this.value || ""; renderWpMuseum(); });
            if (byId("wpMuseumRarityFilter")) byId("wpMuseumRarityFilter").addEventListener("change", function () { wpMuseumRarityFilterVal = this.value || "all"; renderWpMuseum(); });
            if (byId("wpMuseumOwnedFilter")) byId("wpMuseumOwnedFilter").addEventListener("change", function () {
                wpMuseumOwnedFilterVal = this.value || "owned";
                if (wpMuseumOwnedFilterVal === "all" || wpMuseumOwnedFilterVal === "missing") {
                    loadWpMuseumCatalog().then(renderWpMuseum).catch(function () {});
                }
                renderWpMuseum();
            });
            if (byId("drawWpMuseumBtn")) byId("drawWpMuseumBtn").addEventListener("click", openWpMuseumPack);

            // Pin Companion button in Poké Zoom Modal
            if (byId("pokePinCompanionBtn")) {
                byId("pokePinCompanionBtn").addEventListener("click", function () {
                    const entry = currentPokeZoomList && currentPokeZoomList[currentPokeZoomIndex];
                    if (!entry) return;
                    if (!Array.isArray(gameData.pinnedCompanions)) gameData.pinnedCompanions = [];
                    const idx = gameData.pinnedCompanions.indexOf(entry.id);
                    if (idx >= 0) {
                        gameData.pinnedCompanions.splice(idx, 1);
                        showToast(getPokemonNameDe(entry.id) + " als Begleiter entfernt.", "info");
                    } else {
                        if (gameData.pinnedCompanions.length >= 3) gameData.pinnedCompanions.shift();
                        gameData.pinnedCompanions.push(entry.id);
                        showToast("📌 " + getPokemonNameDe(entry.id) + " als Begleiter angepinnt!", "success");
                    }
                    updateHeaderPacksAndCompanions();
                    scheduleCloudSave();
                });
            }

            // Walking Pad buttons (cleanly separated elevation & WP-Pack grants)
            if (byId("quickWalkingPad7PctBtn")) {
                byId("quickWalkingPad7PctBtn").addEventListener("click", function () {
                    gameData.totalElevationHm = (Number(gameData.totalElevationHm) || 0) + 191;
                    addQuickStepsToday(3500, 30);
                    grantWpMuseumPack(1, "7% Steigung");
                    renderElevationStats();
                    scheduleCloudSave();
                });
            }
            if (byId("quickWalkingPadBtn")) byId("quickWalkingPadBtn").addEventListener("click", function () { grantWpMuseumPack(1, "Walking Pad 30 Min."); });
            if (byId("quickWalkingPad60Btn")) byId("quickWalkingPad60Btn").addEventListener("click", function () { grantWpMuseumPack(2, "Walking Pad 60 Min."); });

            setTimeout(function () {
                renderElevationStats();
                renderWpMuseum();
                updateHeaderPacksAndCompanions();
                syncMobileBottomNav();
            }, 300);
        })();
        })();