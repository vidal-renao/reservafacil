import { ImageResponse } from 'next/og';

// Iconos de la PWA como PNG, generados al compilar (no hay binarios en el repositorio). El icono «maskable» deja un margen
// seguro del 20 % porque el sistema lo recorta con distintas formas.
export const dynamic = 'force-static';

const ICONS = {
  'icon-192.png': { size: 192, safe: 0, radius: 0.22 },
  'icon-512.png': { size: 512, safe: 0, radius: 0.22 },
  'icon-maskable-512.png': { size: 512, safe: 0.2, radius: 0 },
} as const;

type IconName = keyof typeof ICONS;
const isIconName = (name: string): name is IconName => Object.hasOwn(ICONS, name);

export function generateStaticParams(): { name: string }[] {
  return Object.keys(ICONS).map((name) => ({ name }));
}

export async function GET(_request: Request, context: { params: Promise<{ name: string }> }): Promise<Response> {
  const { name } = await context.params;
  if (!isIconName(name)) return new Response(null, { status: 404 });
  const { size, safe, radius } = ICONS[name];
  const letter = Math.round(size * (0.62 - safe));
  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: '#0b5cad',
          borderRadius: Math.round(size * radius),
          color: '#ffffff',
          fontSize: letter,
          fontWeight: 700,
        }}
      >
        R
      </div>
    ),
    { width: size, height: size },
  );
}
