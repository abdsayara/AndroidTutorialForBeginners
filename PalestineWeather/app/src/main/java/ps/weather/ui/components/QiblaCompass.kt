package ps.weather.ui.components

import android.content.Context
import android.hardware.GeomagneticField
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.widthIn
import ps.weather.ui.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.rotate
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import ps.weather.ui.theme.Pw
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.roundToInt
import kotlin.math.sin

/** Within this many degrees the phone counts as facing the qibla. */
private const val ON_TARGET = 5f

private fun norm(a: Float) = ((a % 360f) + 360f) % 360f
/** The signed turn from a to b, -180..180 (positive: to the right). */
private fun turn(a: Float, b: Float) = ((b - a + 540f) % 360f) - 180f

/**
 * The qibla compass: the dial turns with the phone (true north, from the compass sensor and the
 * magnetic declination at the place), the Kaaba sits on its rim at the qibla's [bearing], and a line
 * says which way to turn. Without a compass sensor it shows the bearing alone.
 */
@Composable
fun QiblaCompass(bearing: Double, lat: Double, lon: Double) {
    val context = LocalContext.current
    val haptics = LocalHapticFeedback.current
    var heading by remember { mutableStateOf<Float?>(null) }
    var weak by remember { mutableStateOf(false) }
    val noSensor = remember {
        val sm = context.getSystemService(Context.SENSOR_SERVICE) as SensorManager
        sm.getDefaultSensor(Sensor.TYPE_ROTATION_VECTOR) == null && sm.getDefaultSensor(Sensor.TYPE_GEOMAGNETIC_ROTATION_VECTOR) == null
    }

    DisposableEffect(lat, lon) {
        val sm = context.getSystemService(Context.SENSOR_SERVICE) as SensorManager
        val sensor = sm.getDefaultSensor(Sensor.TYPE_ROTATION_VECTOR) ?: sm.getDefaultSensor(Sensor.TYPE_GEOMAGNETIC_ROTATION_VECTOR)
        val declination = GeomagneticField(lat.toFloat(), lon.toFloat(), 0f, System.currentTimeMillis()).declination
        val matrix = FloatArray(9)
        val angles = FloatArray(3)
        val listener = object : SensorEventListener {
            override fun onSensorChanged(e: SensorEvent) {
                SensorManager.getRotationMatrixFromVector(matrix, e.values)
                SensorManager.getOrientation(matrix, angles)
                heading = norm(Math.toDegrees(angles[0].toDouble()).toFloat() + declination)
            }
            override fun onAccuracyChanged(s: Sensor, accuracy: Int) {
                weak = accuracy == SensorManager.SENSOR_STATUS_UNRELIABLE || accuracy == SensorManager.SENSOR_STATUS_ACCURACY_LOW
            }
        }
        if (sensor != null) sm.registerListener(listener, sensor, SensorManager.SENSOR_DELAY_UI)
        onDispose { sm.unregisterListener(listener) }
    }

    // The dial eases to each reading the short way round, so it does not jitter.
    val shown = remember { Animatable(0f) }
    var started by remember { mutableStateOf(false) }
    LaunchedEffect(heading) {
        val h = heading ?: return@LaunchedEffect
        if (!started) { shown.snapTo(h); started = true } else shown.animateTo(shown.value + turn(shown.value, h), tween(180))
    }
    val q = bearing.toFloat()
    val off = if (heading == null) null else turn(norm(shown.value), q)
    val onTarget = off != null && abs(off) <= ON_TARGET
    LaunchedEffect(onTarget) { if (onTarget) haptics.performHapticFeedback(HapticFeedbackType.LongPress) }

    val measurer = rememberTextMeasurer()
    val green = Color(0xFF1E9E5A)
    Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Text("اتجاه القبلة · ${bearing.roundToInt()}° من الشمال", fontSize = 15.sp, fontWeight = FontWeight.SemiBold, color = Pw.Ink)
        Canvas(Modifier.fillMaxWidth().widthIn(max = 320.dp).aspectRatio(1f)) {
            val r = size.minDimension / 2f * 0.9f
            val c = Offset(size.width / 2f, size.height / 2f + size.minDimension * 0.04f)
            // The fixed mark at the top: where the phone points.
            drawPath(Path().apply {
                moveTo(c.x, c.y - r - r * 0.17f); lineTo(c.x + r * 0.07f, c.y - r * 1.04f); lineTo(c.x - r * 0.07f, c.y - r * 1.04f); close()
            }, if (onTarget) green else Color(0xFF8A7B63))
            drawCircle(Color(0xFF2B3440), r * 1.0f, c)
            drawCircle(if (onTarget) Color(0xFFE5F6EA) else Color(0xFFFBF4E6), r * 0.93f, c)
            val turnBy = -shown.value
            rotate(turnBy, c) {
                for (d in 0 until 360 step 5) {
                    val major = d % 30 == 0
                    val a = Math.toRadians(d.toDouble())
                    val o = r * 0.93f
                    val i = if (major) r * 0.85f else r * 0.89f
                    drawLine(
                        if (major) Color(0xFF3D3326) else Color(0xFF8A7B63),
                        Offset(c.x + (sin(a) * i).toFloat(), c.y - (cos(a) * i).toFloat()),
                        Offset(c.x + (sin(a) * o).toFloat(), c.y - (cos(a) * o).toFloat()),
                        strokeWidth = if (major) 2.2f * density / 2 else 1.2f * density / 2,
                    )
                }
                // The needle to the qibla.
                rotate(q, c) {
                    drawPath(Path().apply {
                        moveTo(c.x, c.y - r * 0.6f); lineTo(c.x + r * 0.055f, c.y - r * 0.08f); lineTo(c.x, c.y - r * 0.02f); lineTo(c.x - r * 0.055f, c.y - r * 0.08f); close()
                    }, Pw.Brand)
                    drawPath(Path().apply {
                        moveTo(c.x, c.y); lineTo(c.x + r * 0.045f, c.y + r * 0.08f); lineTo(c.x, c.y + r * 0.3f); lineTo(c.x - r * 0.045f, c.y + r * 0.08f); close()
                    }, Color(0xFFB9AD98))
                }
            }
            // The letters and the Kaaba go round with the dial but stay upright.
            fun at(deg: Float, dist: Float): Offset {
                val a = Math.toRadians((deg + turnBy).toDouble())
                return Offset(c.x + (sin(a) * dist).toFloat(), c.y - (cos(a) * dist).toFloat())
            }
            listOf("ش" to 0f, "ق" to 90f, "ج" to 180f, "غ" to 270f).forEach { (t, d) ->
                val m = measurer.measure(ps.weather.i18n.tr(t), TextStyle(fontSize = 17.sp, fontWeight = FontWeight.Bold, color = if (d == 0f) Color(0xFFC0392B) else Color(0xFF3D3326)))
                val p = at(d, r * 0.72f)
                drawText(m, topLeft = Offset(p.x - m.size.width / 2f, p.y - m.size.height / 2f))
            }
            drawKaaba(at(q, r * 0.72f), r * 0.1f)
            drawCircle(Color(0xFF2B3440), r * 0.045f, c)
        }
        val say = when {
            noSensor -> "لا توجد بوصلة في هذا الهاتف. القبلة على ${bearing.roundToInt()}° من الشمال (جنوب شرق)."
            off == null -> "ضع الهاتف أفقياً بعيداً عن المعادن والمغناطيس."
            onTarget -> "أنت باتجاه القبلة ✓"
            else -> "استدر ${if (off > 0) "يميناً" else "يساراً"} ${abs(off).roundToInt()}°"
        }
        Text(say, fontSize = 16.sp, fontWeight = FontWeight.SemiBold, color = if (onTarget) green else Pw.Ink)
        if (weak && !noSensor) Text("البوصلة تحتاج معايرة: حرّك الهاتف في الهواء على شكل الرقم 8.", fontSize = 13.sp, color = Pw.Muted)
    }
}

/** The Kaaba: a dark block with its gold band. */
private fun DrawScope.drawKaaba(center: Offset, half: Float) {
    drawRoundRect(Color(0xFF16181B), Offset(center.x - half, center.y - half), Size(half * 2, half * 2), CornerRadius(half * 0.25f))
    drawRect(Color(0xFFD4A437), Offset(center.x - half, center.y - half * 0.55f), Size(half * 2, half * 0.38f))
}
