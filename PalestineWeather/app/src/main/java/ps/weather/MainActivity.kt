package ps.weather

import android.Manifest
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.LocalContentColor
import ps.weather.ui.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalView
import androidx.core.view.WindowCompat
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import ps.weather.data.City
import ps.weather.data.Http
import ps.weather.data.Prefs
import ps.weather.ui.components.PwIcons
import ps.weather.ui.components.SkyBackground
import ps.weather.ui.components.WelcomeSheet
import ps.weather.ui.components.Intro
import ps.weather.ui.map.MapScreen
import ps.weather.ui.screens.AboutScreen
import ps.weather.ui.screens.DirectoryScreen
import ps.weather.ui.screens.PlaceScreen
import ps.weather.ui.screens.AlertsScreen
import ps.weather.ui.screens.CitiesScreen
import ps.weather.ui.screens.CurrencyScreen
import ps.weather.ui.screens.FarmingScreen
import ps.weather.ui.screens.FarmScreen
import ps.weather.ui.screens.FarmSetupScreen
import ps.weather.ui.screens.HomeScreen
import ps.weather.ui.screens.HourlyScreen
import ps.weather.ui.screens.MoreScreen
import ps.weather.ui.screens.ReportScreen
import ps.weather.ui.screens.ReportsScreen
import ps.weather.ui.screens.RoadsScreen
import ps.weather.ui.screens.StationsScreen
import ps.weather.ui.screens.SatelliteScreen
import ps.weather.ui.screens.WeatherMapsScreen
import ps.weather.ui.screens.PrayerScreen
import ps.weather.ui.screens.Sub
import ps.weather.ui.theme.Pw
import ps.weather.ui.theme.PalestineWeatherTheme
import ps.weather.widget.WeatherWidget
import ps.weather.push.Push
import ps.weather.work.AlertWorker
import ps.weather.work.DailyWorkers

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        Http.init(this)
        AlertWorker.ensureChannel(this)
        AlertWorker.schedule(this)
        DailyWorkers.ensureChannels(this)
        DailyWorkers.schedule(this)
        Push.sync(this)
        val openAlerts = intent?.getBooleanExtra("openAlerts", false) == true
        // A widget opens its own page (prayer times, currency, warnings).
        val openSub = intent?.getStringExtra("open")?.let { runCatching { Sub.valueOf(it) }.getOrNull() }
            ?: if (openAlerts) Sub.ALERTS else null
        val firstStart = savedInstanceState == null
        ps.weather.i18n.I18n.load(this)
        Pw.sky = runCatching { ps.weather.data.Sky.valueOf(Prefs(this).lastSky) }.getOrDefault(ps.weather.data.Sky.DAY)
        setContent {
            PalestineWeatherTheme {
                // Arabic reads right to left, English left to right, whatever the device language.
                CompositionLocalProvider(LocalLayoutDirection provides if (ps.weather.i18n.I18n.en) LayoutDirection.Ltr else LayoutDirection.Rtl) {
                    var intro by remember { mutableStateOf(firstStart && openSub == null) }
                    Box(Modifier.fillMaxSize()) {
                        App(openSub)
                        // The opening: the logo comes together over the sky.
                        if (intro) Intro(Pw.sky) { intro = false }
                    }
                }
            }
        }
    }
}

private enum class Tab(val label: String, val icon: ImageVector) {
    HOME("الرئيسية", PwIcons.Home),
    MAP("الخريطة", PwIcons.Map),
    CITIES("المدن", PwIcons.Pin),
    ROADS("الطرق", PwIcons.Road),
    MORE("المزيد", PwIcons.More),
}

@Composable
private fun App(initialSub: Sub?) {
    val context = LocalContext.current
    val prefs = remember { Prefs(context.applicationContext) }
    // Glass over the sky, unless the person chose «الوضع الفاتح».
    // The light mode is gone: every screen is glass over the sky.
    remember { Pw.glass = true; prefs.lightTheme = false }
    var city by remember { mutableStateOf(prefs.selectedPlace()) }
    ps.weather.data.AdsRepository.place = city
    var tab by rememberSaveable { mutableStateOf(Tab.HOME) }
    var sub by rememberSaveable { mutableStateOf(initialSub) }
    // Bumped when a setup is saved: the setup and its page share one `sub`, and the saved system lives in
    // plain preferences, so without it the screen would not notice the save until reopened.
    var saves by remember { mutableStateOf(0) }
    var reportId by rememberSaveable { mutableStateOf(0) }
    var placeId by rememberSaveable { mutableStateOf(0L) }
    var welcome by remember { mutableStateOf(!prefs.welcomed) }
    // Picking the right place after «لا، اختر مكاني»: the next place chosen is remembered for that spot.
    var fixing by remember { mutableStateOf(false) }
    LaunchedEffect(tab, sub) { if (tab != Tab.CITIES || sub != null) fixing = false }
    LaunchedEffect(Pw.sky) { prefs.lastSky = Pw.sky.name }

    val notifPermission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) {}
    LaunchedEffect(Unit) {
        if (Build.VERSION.SDK_INT >= 33) notifPermission.launch(Manifest.permission.POST_NOTIFICATIONS)
    }

    fun selectCity(c: City) {
        city = c
        prefs.select(c)
        // Rain-on-its-way alerts follow the chosen place's area.
        ps.weather.push.Push.sync(context)
        WeatherWidget.refreshSoon(context)
        sub = null
        tab = Tab.HOME
    }

    // Glass over the sky on every screen; the system bars take the sky's ends.
    val view = LocalView.current
    SideEffect {
        val activity = context as? ComponentActivity ?: return@SideEffect
        val light = !Pw.glass
        val stops = if (light) listOf(Pw.Ground, Pw.Ground) else Pw.skyStops()
        @Suppress("DEPRECATION")
        activity.window.statusBarColor = stops.first().toArgb()
        @Suppress("DEPRECATION")
        activity.window.navigationBarColor = stops.last().toArgb()
        WindowCompat.getInsetsController(activity.window, view).apply {
            isAppearanceLightStatusBars = light
            isAppearanceLightNavigationBars = light
        }
    }

    BackHandler(enabled = sub != null || tab != Tab.HOME) {
        sub = when (sub) {
            null -> { tab = Tab.HOME; null }
            Sub.REPORT -> Sub.REPORTS
            Sub.PLACE -> Sub.DIRECTORY
            Sub.FARM, Sub.FARM_SETUP -> Sub.FARMING
            Sub.SOLAR_SETUP -> if (prefs.solar != null) Sub.SOLAR else null
            Sub.WELL_SETUP -> if (prefs.well != null) Sub.WELL else null
            else -> null
        }
    }

    // Text and icons take the theme's ink unless they say otherwise.
    CompositionLocalProvider(LocalContentColor provides Pw.Ink) {
    Box(Modifier.fillMaxSize()) {
    SkyBackground(Pw.sky, Modifier.matchParentSize())
    Column(Modifier.fillMaxSize().statusBarsPadding()) {
        Box(Modifier.weight(1f).fillMaxWidth()) {
            val back = { sub = null }
            when (sub) {
                Sub.NOTIFICATIONS -> ps.weather.ui.screens.NotificationsScreen(prefs, back)
                Sub.UNITS -> ps.weather.ui.screens.UnitsScreen(prefs, back)
                Sub.LANGUAGE -> ps.weather.ui.screens.LanguageScreen(back)
                Sub.RAIN -> ps.weather.ui.screens.RainAmountsScreen(back)
                Sub.SOLAR -> if (saves >= 0 && prefs.solar == null) ps.weather.ui.screens.SolarSetupScreen(prefs, city, onSaved = { saves++; sub = Sub.SOLAR }, onBack = back)
                    else ps.weather.ui.screens.SolarScreen(city, prefs, onEdit = { sub = Sub.SOLAR_SETUP }, onBack = back)
                Sub.SOLAR_SETUP -> ps.weather.ui.screens.SolarSetupScreen(prefs, city, onSaved = { saves++; sub = Sub.SOLAR }, onBack = { sub = if (prefs.solar != null) Sub.SOLAR else null })
                Sub.SEASONS -> ps.weather.ui.screens.SeasonsScreen(city, back)
                Sub.WELL -> if (saves >= 0 && prefs.well == null) ps.weather.ui.screens.WellSetupScreen(prefs, city, onSaved = { saves++; sub = Sub.WELL }, onBack = back)
                    else ps.weather.ui.screens.WellScreen(city, prefs, onEdit = { sub = Sub.WELL_SETUP }, onBack = back)
                Sub.WELL_SETUP -> ps.weather.ui.screens.WellSetupScreen(prefs, city, onSaved = { saves++; sub = Sub.WELL }, onBack = { sub = if (prefs.well != null) Sub.WELL else null })
                Sub.SEA -> ps.weather.ui.screens.SeaScreen(city, prefs, back)
                Sub.HISTORY -> ps.weather.ui.screens.HistoryScreen(city, back)
                Sub.BEES -> ps.weather.ui.screens.BeesScreen(city, back)
                Sub.FAVORITES -> ps.weather.ui.screens.FavoritesScreen(prefs, onOpen = { sub = null; selectCity(it) }, onAdd = { sub = null; tab = Tab.CITIES }, onBack = back)
                Sub.FARMING -> FarmingScreen(city, prefs, onOpenFarm = { sub = if (prefs.farm != null) Sub.FARM else Sub.FARM_SETUP }, onBack = back)
                Sub.FARM -> FarmScreen(prefs, onEdit = { sub = Sub.FARM_SETUP }, onBack = { sub = Sub.FARMING })
                Sub.FARM_SETUP -> FarmSetupScreen(prefs, city, onSaved = { sub = Sub.FARM; AlertWorker.runNow(context) }, onBack = { sub = Sub.FARMING })
                Sub.HOURLY -> HourlyScreen(city, back)
                Sub.PRAYER -> PrayerScreen(city, prefs, back)
                Sub.ALERTS -> AlertsScreen(prefs, back)
                Sub.REPORTS -> ReportsScreen(onOpen = { reportId = it; sub = Sub.REPORT }, onBack = back)
                Sub.REPORT -> ReportScreen(reportId) { sub = Sub.REPORTS }
                Sub.STATIONS -> StationsScreen(back)
                Sub.CURRENCY -> CurrencyScreen(prefs, back)
                Sub.SATELLITE -> SatelliteScreen(city, back)
                Sub.WEATHER_MAPS -> WeatherMapsScreen(city, back)
                Sub.ABOUT -> AboutScreen(back)
                Sub.DIRECTORY -> DirectoryScreen(onOpen = { placeId = it; sub = Sub.PLACE }, onBack = back)
                Sub.PLACE -> PlaceScreen(placeId) { sub = Sub.DIRECTORY }
                null -> when (tab) {
                    Tab.HOME -> HomeScreen(
                        city, prefs, onPickCity = { tab = Tab.CITIES }, onHourly = { sub = Sub.HOURLY },
                        onOpenRoads = { tab = Tab.ROADS },
                        onAlerts = { sub = Sub.ALERTS },
                        onPrayer = { sub = Sub.PRAYER },
                        onSatellite = { sub = Sub.SATELLITE },
                        onWeatherMaps = { sub = Sub.WEATHER_MAPS },
                        onReport = { reportId = it; sub = Sub.REPORT },
                        onReports = { sub = Sub.REPORTS },
                        // Keep a village / GPS point's height so the cities page can show it too.
                        onElevation = { e -> if (!city.isListed && city.elevation != e) { city = city.copy(elevation = e); prefs.select(city) } },
                        // «نعم» is remembered for this spot too, so the next location here is not asked about.
                        onConfirmPlace = { city = prefs.saveFix(city, city).copy(elevation = city.elevation); prefs.select(city) },
                        onFixPlace = { fixing = true; tab = Tab.CITIES },
                        onRain = { sub = Sub.RAIN },
                        onSolar = { sub = Sub.SOLAR },
                        onSeasons = { sub = Sub.SEASONS },
                        onWell = { sub = Sub.WELL },
                        onSea = { sub = Sub.SEA },
                        onHistory = { sub = Sub.HISTORY },
                    )
                    Tab.MAP -> MapScreen(city, onOpenCity = ::selectCity)
                    Tab.CITIES -> CitiesScreen(prefs, city, fixing = fixing && city.kind == ps.weather.data.PlaceKind.GPS, onSelect = { c ->
                        val gps = city
                        if (fixing && gps.kind == ps.weather.data.PlaceKind.GPS && c.id != gps.id) selectCity(prefs.saveFix(gps, c)) else selectCity(c)
                        fixing = false
                    })
                    Tab.ROADS -> RoadsScreen()
                    Tab.MORE -> MoreScreen(prefs, city, onOpen = { sub = it })
                }
            }
        }
        HorizontalDivider(color = Pw.Line)
        Row(Modifier.fillMaxWidth().background(Pw.Bar).navigationBarsPadding().height(72.dp)) {
            Tab.entries.forEach { t ->
                val active = sub == null && tab == t
                Column(
                    Modifier.weight(1f).fillMaxHeight()
                        .semantics { selected = active }
                        .clickable(role = Role.Tab) { sub = null; tab = t },
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(4.dp, Alignment.CenterVertically),
                ) {
                    val color = if (active) Pw.Link else Pw.Muted
                    Icon(t.icon, null, tint = color, modifier = Modifier.size(24.dp))
                    Text(t.label, fontSize = 12.sp, color = color, fontWeight = if (active) FontWeight.SemiBold else FontWeight.Normal)
                }
            }
        }
    }
    // First launch: hello, and pick your town.
    if (welcome) WelcomeSheet(
        city.name,
        onPick = { welcome = false; prefs.welcomed = true; sub = null; tab = Tab.CITIES },
        onLater = { welcome = false; prefs.welcomed = true },
    )
    }
    }
}
