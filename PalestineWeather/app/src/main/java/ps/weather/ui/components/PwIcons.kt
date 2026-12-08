package ps.weather.ui.components

import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.graphics.vector.PathParser
import androidx.compose.ui.unit.dp

/** Line icons from the app's design, built from SVG path data (24×24, 2px stroke). */
object PwIcons {
    private fun circle(cx: Float, cy: Float, r: Float) =
        "M${cx - r} ${cy}a$r $r 0 1 0 ${2 * r} 0a$r $r 0 1 0 ${-2 * r} 0"

    private fun icon(name: String, vararg paths: String, filled: Boolean = false, mirror: Boolean = false): ImageVector =
        ImageVector.Builder(name, 24.dp, 24.dp, 24f, 24f, autoMirror = mirror).apply {
            paths.forEach { d ->
                addPath(
                    pathData = PathParser().parsePathString(d).toNodes(),
                    fill = if (filled) SolidColor(Color.Black) else null,
                    stroke = if (filled) null else SolidColor(Color.Black),
                    strokeLineWidth = 2f,
                    strokeLineCap = StrokeCap.Round,
                    strokeLineJoin = StrokeJoin.Round,
                )
            }
        }.build()

    val Home = icon("home", "M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z")
    val Map = icon("map", "M9 4L3 6v14l6-2 6 2 6-2V4l-6 2-6-2z", "M9 4v14M15 6v14")
    val Pin = icon("pin", "M12 21s7-6.2 7-12a7 7 0 0 0-14 0c0 5.8 7 12 7 12z", circle(12f, 9f, 2.5f))
    val Leaf = icon("leaf", "M5 19C5 10 11 5 20 4c-1 9-6 15-15 15z", "M5 19l7-7")
    val More = icon("more", circle(5f, 12f, 1f), circle(12f, 12f, 1f), circle(19f, 12f, 1f))
    val Search = icon("search", circle(11f, 11f, 7f), "M20 20l-4-4")
    // Drawn left to right, turned round in Arabic.
    val Back = icon("back", "M15 6l-6 6 6 6", mirror = true)
    val Forward = icon("forward", "M9 6l6 6-6 6", mirror = true)
    val Clock = icon("clock", circle(12f, 12f, 9f), "M12 7v5l3 2")
    val Bell = icon("bell", "M6 16V11a6 6 0 0 1 12 0v5l2 2H4z", "M10 21h4")
    val Share = icon("share", circle(18f, 5f, 2.5f), circle(6f, 12f, 2.5f), circle(18f, 19f, 2.5f), "M8.2 10.8l7.6-4.4M8.2 13.2l7.6 4.4")
    val Road = icon("road", "M8 3L4 21M16 3l4 18", "M12 4v2.5M12 10.5v3M12 17.5V20")
    val Edit = icon("edit", "M4 20h4L19 9l-4-4L4 16z", "M13 7l4 4")
    val Sea = icon("sea", "M2 9c2.5 0 2.5-2 5-2s2.5 2 5 2 2.5-2 5-2 2.5 2 5 2M2 15c2.5 0 2.5-2 5-2s2.5 2 5 2 2.5-2 5-2 2.5 2 5 2")
    val Calendar = icon("calendar", "M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z", "M3 10h18M8 3v4M16 3v4")
    val Sun = icon("sun", circle(12f, 12f, 4f), "M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4")
    val Refresh = icon("refresh", "M20 11a8 8 0 1 0-2.3 5.7", "M20 4v7h-7")
    val Info = icon("info", "M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18z", "M12 11v6M12 7.5v.5")
    val Star = icon("star", "M12 3l2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3 6.4 20.2l1.1-6.2L3 9.6l6.2-.9z")
    val StarFilled = icon("starFilled", "M12 3l2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3 6.4 20.2l1.1-6.2L3 9.6l6.2-.9z", filled = true)
    val Play = icon("play", "M17 5v14L6 12z", filled = true)
    val Pause = icon("pause", "M6 5h4v14H6zM14 5h4v14h-4z", filled = true)
    val Check = icon("check", "M5 12.5l4.5 4.5L19 7.5")
    val Plus = icon("plus", "M12 5v14M5 12h14")
    val Minus = icon("minus", "M5 12h14")
    val Close = icon("close", "M6 6l12 12M18 6L6 18")
    val Layers = icon("layers", "M12 3 3 8l9 5 9-5z", "m3 12 9 5 9-5", "m3 16 9 5 9-5")
    val Expand = icon("expand", "M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5")
    val Regions = icon("regions", "M4 4h4M12 4h4M20 4v4M20 12v4M20 20h-4M12 20H8M4 20v-4M4 12V8")
    val Locate = icon("locate", circle(12f, 12f, 3f), "M12 2v3M12 19v3M2 12h3M19 12h3")
    val Drop = icon("drop", "M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z")
    val Cloud = icon("cloud", "M7 18h10a4 4 0 0 0 .6-7.95A6 6 0 0 0 6.2 10.6 3.7 3.7 0 0 0 7 18z")
    val ChevronDown = icon("chevronDown", "M6 9l6 6 6-6")
    val Bolt = icon("bolt", "M13 2 4 14h7l-1 8 9-12h-7z")
    val Wind = icon("wind", "M3 9h11a3 3 0 1 0-3-3M3 15h15a3 3 0 1 1-3 3")
    val Moon = icon("moon", "M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z")
    val Compass = icon("compass", circle(12f, 12f, 10f), "M12 12l5-7-2 8z")
    val News = icon("news", "M4 5h13v14H6a2 2 0 0 1-2-2z", "M17 9h3v8a2 2 0 0 1-2 2", "M8 9h5M8 13h5")
    val Coins = icon("coins", circle(9f, 9f, 6f), "M15.5 9.6A6 6 0 1 1 9.6 15.5")
    val Thermometer = icon("thermometer", "M14 14.8V5a2 2 0 0 0-4 0v9.8a4 4 0 1 0 4 0z")
    val Snowflake = icon("snowflake", "M12 2v20M4 7l16 10M20 7L4 17M9 3l3 2 3-2M9 21l3-2 3 2")
    val Wave = icon("wave", "M2 12h4l2-6 3 12 3-9 2 3h6")
    val ArrowUp = icon("arrowUp", "M12 20V4M5 11l7-7 7 7")
    val Phone = icon("phone", "M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z")
    val Globe = icon("globe", circle(12f, 12f, 9f), "M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18")
    val Book = icon("book", "M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z", "M4 19V5M8 7h7")
    val Trash = icon("trash", "M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3")
}
