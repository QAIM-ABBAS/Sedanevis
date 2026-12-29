// صدانویس — GPL-3.0-or-later. Decodes any audio track Android can read to 16 kHz mono float.
package ir.sadanevis.app;

import android.media.AudioFormat;
import android.media.MediaCodec;
import android.media.MediaExtractor;
import android.media.MediaFormat;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;

final class AudioDecoder {
    interface Sink { void pcm(float[] buf, int n, float progress) throws Exception; }
    interface Cancel { boolean cancelled(); }
    static final class NoAudioException extends Exception { NoAudioException() { super("no audio track"); } }

    /** Returns the duration in seconds (from the container, or counted). */
    static double decode(String path, Sink sink, Cancel cancel) throws Exception {
        MediaExtractor ex = new MediaExtractor();
        MediaCodec codec = null;
        try {
            ex.setDataSource(path);
            int track = -1;
            MediaFormat fmt = null;
            for (int i = 0; i < ex.getTrackCount(); i++) {
                MediaFormat f = ex.getTrackFormat(i);
                String mime = f.getString(MediaFormat.KEY_MIME);
                if (mime != null && mime.startsWith("audio/")) { track = i; fmt = f; break; }
            }
            if (track < 0) throw new NoAudioException();
            ex.selectTrack(track);
            long durUs = fmt.containsKey(MediaFormat.KEY_DURATION) ? fmt.getLong(MediaFormat.KEY_DURATION) : 0;
            int rate = fmt.containsKey(MediaFormat.KEY_SAMPLE_RATE) ? fmt.getInteger(MediaFormat.KEY_SAMPLE_RATE) : 16000;
            int ch = fmt.containsKey(MediaFormat.KEY_CHANNEL_COUNT) ? fmt.getInteger(MediaFormat.KEY_CHANNEL_COUNT) : 1;
            int enc = AudioFormat.ENCODING_PCM_16BIT;
            codec = MediaCodec.createDecoderByType(fmt.getString(MediaFormat.KEY_MIME));
            codec.configure(fmt, null, null, 0);
            codec.start();
            Resampler rs = new Resampler(rate);
            MediaCodec.BufferInfo info = new MediaCodec.BufferInfo();
            boolean inEos = false, outEos = false;
            float[] mono = new float[0];
            float[] out = new float[0];
            long lastPtsUs = 0, samples16k = 0;
            while (!outEos) {
                if (cancel.cancelled()) return 0;
                if (!inEos) {
                    int ii = codec.dequeueInputBuffer(10000);
                    if (ii >= 0) {
                        ByteBuffer ib = codec.getInputBuffer(ii);
                        int n = ex.readSampleData(ib, 0);
                        if (n < 0) {
                            codec.queueInputBuffer(ii, 0, 0, 0, MediaCodec.BUFFER_FLAG_END_OF_STREAM);
                            inEos = true;
                        } else {
                            codec.queueInputBuffer(ii, 0, n, ex.getSampleTime(), 0);
                            ex.advance();
                        }
                    }
                }
                int oi = codec.dequeueOutputBuffer(info, 10000);
                if (oi == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
                    MediaFormat of = codec.getOutputFormat();
                    if (of.containsKey(MediaFormat.KEY_SAMPLE_RATE)) rate = of.getInteger(MediaFormat.KEY_SAMPLE_RATE);
                    if (of.containsKey(MediaFormat.KEY_CHANNEL_COUNT)) ch = of.getInteger(MediaFormat.KEY_CHANNEL_COUNT);
                    if (of.containsKey(MediaFormat.KEY_PCM_ENCODING)) enc = of.getInteger(MediaFormat.KEY_PCM_ENCODING);
                    rs.setRate(rate);
                } else if (oi >= 0) {
                    if ((info.flags & MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0) outEos = true;
                    if (info.size > 0) {
                        ByteBuffer ob = codec.getOutputBuffer(oi);
                        ob.position(info.offset);
                        ob.limit(info.offset + info.size);
                        ob.order(ByteOrder.nativeOrder());
                        int bps = enc == AudioFormat.ENCODING_PCM_FLOAT ? 4 : enc == AudioFormat.ENCODING_PCM_8BIT ? 1 : 2;
                        int chs = Math.max(1, ch);
                        int frames = info.size / (bps * chs);
                        if (mono.length < frames) mono = new float[frames];
                        if (enc == AudioFormat.ENCODING_PCM_FLOAT) {
                            java.nio.FloatBuffer fb = ob.slice().order(ByteOrder.nativeOrder()).asFloatBuffer();
                            for (int f = 0; f < frames; f++) {
                                float s = 0;
                                for (int c = 0; c < chs; c++) s += fb.get(f * chs + c);
                                mono[f] = s / chs;
                            }
                        } else if (bps == 1) {
                            for (int f = 0; f < frames; f++) {
                                float s = 0;
                                for (int c = 0; c < chs; c++) s += ((ob.get(info.offset + f * chs + c) & 0xff) - 128) / 128f;
                                mono[f] = s / chs;
                            }
                        } else {
                            java.nio.ShortBuffer sb = ob.slice().order(ByteOrder.nativeOrder()).asShortBuffer();
                            for (int f = 0; f < frames; f++) {
                                float s = 0;
                                for (int c = 0; c < chs; c++) s += sb.get(f * chs + c);
                                mono[f] = s / (32768f * chs);
                            }
                        }
                        int need = rs.maxOut(frames);
                        if (out.length < need) out = new float[need];
                        int n = rs.process(mono, frames, out);
                        samples16k += n;
                        if (info.presentationTimeUs > lastPtsUs) lastPtsUs = info.presentationTimeUs;
                        float p = durUs > 0 ? Math.min(1f, (float) lastPtsUs / durUs) : 0f;
                        if (n > 0) sink.pcm(out, n, p);
                    }
                    codec.releaseOutputBuffer(oi, false);
                }
            }
            double counted = samples16k / 16000.0;
            return counted > 0 ? counted : durUs / 1e6;
        } finally {
            if (codec != null) { try { codec.stop(); } catch (Exception ignored) {} codec.release(); }
            ex.release();
        }
    }

    /** Streaming resampler to 16 kHz: 4th-order low-pass (two RBJ biquads at 7.2 kHz) then linear interpolation. */
    static final class Resampler {
        private double step, t; private long base; private float prev; private int rate;
        private final double[] z = new double[4]; private double b0, b1, b2, a1, a2; private boolean filter;
        Resampler(int rate) { setRate(rate); }
        void setRate(int r) {
            if (r <= 0) r = 16000;
            if (r == rate) return;
            rate = r; step = r / 16000.0;
            filter = r > 16000;
            if (filter) {
                double w = 2 * Math.PI * 7200.0 / r, alpha = Math.sin(w) / (2 * 0.7071), cw = Math.cos(w), a0 = 1 + alpha;
                b0 = (1 - cw) / 2 / a0; b1 = (1 - cw) / a0; b2 = b0; a1 = -2 * cw / a0; a2 = (1 - alpha) / a0;
            }
        }
        int maxOut(int n) { return (int) (n / step) + 4; }
        int process(float[] x, int n, float[] out) {
            if (filter) {
                for (int s = 0; s < 2; s++) {
                    int k = s * 2;
                    for (int i = 0; i < n; i++) {
                        double in = x[i];
                        double y = b0 * in + z[k];
                        z[k] = b1 * in - a1 * y + z[k + 1];
                        z[k + 1] = b2 * in - a2 * y;
                        x[i] = (float) y;
                    }
                }
            }
            int o = 0;
            long last = base + n - 1;
            while (true) {
                long i = (long) Math.floor(t);
                if (i + 1 > last) break;
                double fr = t - i;
                float s0 = i < base ? prev : x[(int) (i - base)];
                float s1 = x[(int) (i + 1 - base)];
                if (o < out.length) out[o++] = (float) (s0 + (s1 - s0) * fr);
                t += step;
            }
            if (n > 0) prev = x[n - 1];
            base += n;
            return o;
        }
    }
}
