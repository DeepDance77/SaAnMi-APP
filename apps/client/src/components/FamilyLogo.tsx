import type { FamilyLogoInfo } from '@saanmi/shared-types';
import * as ImagePicker from 'expo-image-picker';
import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import Svg, { ClipPath, Defs, Ellipse, Image as SvgImage, Path, Text as SvgText, TextPath } from 'react-native-svg';

import { Button, Card, ErrorBanner, Field, Muted, SuccessBanner } from '@/components/ui';
import { api, apiBlob } from '@/lib/api';
import { appendFile } from '@/lib/files';
import { useRealtimeEvent } from '@/lib/realtime';
import { useThemeColors } from '@/theme/theme';

/** Bild als data:-URL (funktioniert in react-native-svg auf Web, Android und iOS gleich). */
function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(new Error('Bild konnte nicht gelesen werden'));
    r.readAsDataURL(blob);
  });
}

/** Familienlogo laden (und neu laden, wenn es jemand ändert). */
export function useFamilyLogo() {
  const [info, setInfo] = useState<FamilyLogoInfo | null>(null);
  const [image, setImage] = useState<string | null>(null);
  const load = useCallback(() => {
    api<FamilyLogoInfo>('/family/logo-info')
      .then(async (i) => {
        setInfo(i);
        if (!i.has_logo) return setImage(null);
        setImage(await blobToDataUrl(await apiBlob(`/family/logo?v=${encodeURIComponent(i.updated_at ?? '')}`)));
      })
      .catch(() => {});
  }, []);
  useEffect(load, [load]);
  useRealtimeEvent((e) => e.type === 'family_logo', load);
  return { info, image, reload: load };
}

/** Pfad über den oberen Bogen einer Ellipse (links -> oben -> rechts -> unten -> links). */
export function ellipsePath(cx: number, cy: number, rx: number, ry: number): string {
  return `M ${cx - rx} ${cy} A ${rx} ${ry} 0 0 1 ${cx + rx} ${cy} A ${rx} ${ry} 0 0 1 ${cx - rx} ${cy}`;
}

/** Namen mit Abstand, wie auf einem Stempel. */
export function ringText(caption: string): string {
  return caption
    .split(/\s*(?:·|,|\s)\s*/)
    .filter(Boolean)
    .join('  ·  ')
    .toUpperCase();
}

/**
 * Ovales Familienlogo: das Foto (alle im Bild, Querformat) mit den Namen im Bogen darüber.
 * Zeigt nichts, solange kein Foto hinterlegt ist.
 */
export function FamilyLogo({ width = 320 }: { width?: number }) {
  const { info, image } = useFamilyLogo();
  const { c } = useThemeColors();
  if (!info?.has_logo || !image) return null;
  return <FamilyLogoView width={width} image={image} caption={info.caption} color={c.primary} ring={c.surface} />;
}

export function FamilyLogoView({
  width,
  image,
  caption,
  color,
  ring,
}: {
  width: number;
  image: string;
  caption: string;
  color: string;
  ring: string;
}) {
  const w = width;
  const rx = w * 0.4; // Foto
  const ry = rx * 0.64;
  const gap = w * 0.06; // Abstand für die Schrift
  const fontSize = Math.max(12, Math.round(w * 0.052));
  const top = ry + gap + fontSize * 1.1; // Platz für die Namen über dem Foto
  const h = top + ry + 8;
  const cx = w / 2;
  const cy = top;
  const text = ringText(caption);
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={`Familienlogo: ${caption}`}
      testID="family-logo"
      className="items-center"
    >
      <Svg width={w} height={h} viewBox={`0 0 ${w} ${h}`}>
        <Defs>
          <ClipPath id="familyLogoClip">
            <Ellipse cx={cx} cy={cy} rx={rx} ry={ry} />
          </ClipPath>
          <Path id="familyLogoRing" d={ellipsePath(cx, cy, rx + gap * 0.55, ry + gap * 0.55)} />
        </Defs>
        <Ellipse cx={cx} cy={cy} rx={rx + 4} ry={ry + 4} fill={ring} stroke={color} strokeWidth={3} />
        <SvgImage
          href={image}
          x={cx - rx}
          y={cy - ry}
          width={2 * rx}
          height={2 * ry}
          preserveAspectRatio="xMidYMid slice"
          clipPath="url(#familyLogoClip)"
        />
        {text ? (
          <SvgText fill={color} fontSize={fontSize} fontWeight="bold" letterSpacing={1.5} textAnchor="middle">
            <TextPath href="#familyLogoRing" startOffset="25%">
              {text}
            </TextPath>
          </SvgText>
        ) : null}
      </Svg>
    </View>
  );
}

/** Einstellungen (Verwaltung): Foto wählen, Text rundherum, Vorschau, entfernen. */
export function FamilyLogoSettings() {
  const { info, image, reload } = useFamilyLogo();
  const { c } = useThemeColors();
  const [caption, setCaption] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const text = caption ?? info?.custom_caption ?? '';

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      await fn();
      setDone(ok);
      reload();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const pick = async () => {
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.9 });
    if (r.canceled || !r.assets?.length) return;
    const a = r.assets[0];
    const form = new FormData();
    appendFile(form, 'file', { name: a.fileName ?? 'familie.jpg', mime: a.mimeType ?? 'image/jpeg', uri: a.uri, file: a.file });
    await run(() => api('/family/logo', { method: 'PUT', form, timeoutMs: 120_000 }), 'Das Familienlogo ist gespeichert.');
  };

  return (
    <Card>
      {info?.has_logo && image ? (
        <FamilyLogoView width={280} image={image} caption={text.trim() || info.caption} color={c.primary} ring={c.surface} />
      ) : (
        <Muted>
          Noch kein Familienlogo. Wähle ein Familienfoto (am besten im Querformat, alle gut zu sehen). Es erscheint
          oval auf der Startseite, die Namen im Bogen darüber.
        </Muted>
      )}
      <Button label={info?.has_logo ? 'Anderes Foto wählen' : 'Foto wählen'} variant="secondary" loading={busy} onPress={pick} />
      <Field
        label="Text rund um das Logo"
        value={text}
        onChangeText={setCaption}
        maxLength={120}
        placeholder={info?.custom_caption ? undefined : info?.caption || 'z. B. Andreas · Sabrina · Mia'}
      />
      <Muted>Leer lassen = Vornamen der Familie (ohne Gäste).</Muted>
      <Button
        label="Text speichern"
        disabled={busy || caption === null}
        onPress={() =>
          run(async () => {
            await api('/family/logo', { method: 'PATCH', json: { caption: text } });
            setCaption(null);
          }, 'Der Text ist gespeichert.')
        }
      />
      {info?.has_logo ? (
        <Button
          label="Logo entfernen"
          variant="secondary"
          disabled={busy}
          onPress={() => run(() => api('/family/logo', { method: 'DELETE' }), 'Das Familienlogo ist entfernt.')}
        />
      ) : null}
      <SuccessBanner message={done} />
      <ErrorBanner message={error} />
    </Card>
  );
}
