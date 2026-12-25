import { Box, Flex, Heading, SimpleGrid, Text } from '@chakra-ui/react';
import React from 'react';

import { BrandAssetSection } from '~/components/Branding/BrandAssetSection';
import type { ManifestSurfaces, ManifestVariant } from '~/components/Branding/BrandAssetSection';
import { Eyebrow } from '~/components/Branding/BrandAssetSection';
import { BrandImageryStudio } from '~/components/Branding/BrandImageryStudio';
import { BrandPressKit } from '~/components/Branding/BrandPressKit';
import type { ImageryManifestItem, PressKitItem } from '~/components/Branding/BrandPressKit';
import { DEFAULT_SCENE } from '~/components/Branding/brandScenes';
import type { BrandSceneOptions } from '~/components/Branding/brandScenes';
import { LOGO_DEFAULT_COLOURS } from '~/components/Branding/logoMatrix';
import { BRAND_LOGO_VARIANTS } from '~/components/Branding/logoVariants';
import { useLopu } from '~/components/Lopu/useLopu';
import { RAINBOW_PALETTE } from '~/theme/tokens';
import brandingAssets from '~/components/Branding/brandingAssets.generated.json';
import brandingImagery from '~/components/Branding/brandingImagery.generated.json';
import brandingSurfaces from '~/components/Branding/brandingSurfaces.generated.json';

// /branding — Thingtime's brand-resources page, styled after the big-league
// brand centres (full-width sections, one asset per section, imagery first)
// with the Prism design language + rainbow soul. Every logo cut comes from the
// registry in logoVariants.ts and ships transparent, on light and on dark;
// ready-made files live in remix/public/branding (npm run branding-assets) and
// the custom exporter renders anything else client-side from the same voxels.
// The imagery gallery and the studio share one scene engine (brandScenes.ts):
// "Remix" on a gallery picture hands its options to the studio below it.

const MONO = 'var(--tt-font-mono, "JetBrains Mono", monospace)';
const HEAD = 'var(--tt-font-heading, "Space Grotesk", sans-serif)';

const RAINBOW_GRADIENT = `linear-gradient(90deg, var(--tt-rainbow-1, #f34a4a), var(--tt-rainbow-2, #ffbc48), var(--tt-rainbow-3, #58ca70), var(--tt-rainbow-4, #47b5e6), var(--tt-rainbow-5, #a555e8), var(--tt-rainbow-1, #f34a4a))`;

// The lock-ups and their hotpink cuts get a full-width section each; the fun
// cuts share one gallery section. Numbering follows the page top to bottom.
const LOGO_SECTIONS = BRAND_LOGO_VARIANTS.filter((variant) => variant.group !== 'fun');
const FUN_CUTS = BRAND_LOGO_VARIANTS.filter((variant) => variant.group === 'fun');
const numbered = (position: number, label: string) => `${String(position).padStart(2, '0')} · ${label}`;
const FUN_POSITION = LOGO_SECTIONS.length + 1;

const ANCHORS = [
  { href: '#logo', label: 'Wordmark' },
  { href: '#logo-square', label: 'Square' },
  { href: '#icon', label: 'Icon' },
  { href: '#logo-pink', label: 'Pink' },
  { href: '#fun', label: 'Fun cuts' },
  { href: '#press-kit', label: 'Imagery' },
  { href: '#studio', label: 'Studio' },
  { href: '#colours', label: 'Colours' },
  { href: '#usage', label: 'Usage' }
];

// The wordmark palette in reading order, plus the pink cut.
const WORDMARK_SWATCHES = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'x']
  .map((key) => LOGO_DEFAULT_COLOURS[key])
  .concat(['hotpink']);

const USAGE_IDEAS = [
  { emoji: '🎨', text: 'Go ahead and change, modify and create any variations you want! 🎨' },
  { emoji: '🟩', text: 'Scale, stretch, squash or rearrange the voxels to make a version that feels like yours.' },
  { emoji: '🌬️', text: 'Try the exporter’s padding options when you want a little extra room around your design.' },
  { emoji: '🌗', text: 'Play with colours, effects and backgrounds; choose the contrast that feels right for your space.' }
];

// What the studio opens on: the square logo over rolling hills.
const STUDIO_START: BrandSceneOptions = { ...DEFAULT_SCENE, logo: 'logo-square', backdrop: 'sky', pattern: 'hills', seed: 7, logoSize: 0.85 };

const Inner = (props: React.ComponentProps<typeof Box>) => <Box maxW="1240px" mx="auto" px={{ base: '20px', md: '40px' }} {...props} />;

export default function Branding() {
  const lopu = useLopu();
  const manifestBySlug = new Map<string, ManifestVariant>(brandingAssets.variants.map((variant) => [variant.slug, variant as ManifestVariant]));
  const surfacesBySlug = brandingSurfaces as Record<string, ManifestSurfaces>;
  const [studioScene, setStudioScene] = React.useState<BrandSceneOptions>(STUDIO_START);

  const remix = (scene: BrandSceneOptions) => {
    setStudioScene(scene);
    const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    document.getElementById('studio')?.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'start' });
  };

  const copyColour = async (hex: string) => {
    try {
      await navigator.clipboard.writeText(hex);
      lopu({ type: 'toast:copied', title: `${hex} copied 🎨`, status: 'success' });
    } catch {
      lopu({ title: 'Copy failed', description: 'Your browser blocked clipboard access 🥺', status: 'error' });
    }
  };

  return (
    <Box
      width="100%"
      pb="0"
      sx={{
        'section[id]': { scrollMarginTop: 'calc(var(--thingtime-safe-area-top, 0px) + 72px)' },
        '@media (prefers-reduced-motion: reduce)': { '.tt-brand-gradient': { animation: 'none' } }
      }}
    >
      {/* Hero */}
      <Inner as="header" pt="calc(var(--thingtime-safe-area-top, 0px) + 128px)">
        <Eyebrow>Brand resources</Eyebrow>
        <Heading
          as="h1"
          fontFamily={HEAD}
          fontWeight={700}
          letterSpacing="-0.03em"
          lineHeight={1.02}
          fontSize="clamp(42px, 7vw, 84px)"
          color="var(--tt-ink, #16161a)"
          mt="14px"
        >
          Make it{' '}
          <Box
            as="span"
            className="tt-brand-gradient"
            backgroundImage={RAINBOW_GRADIENT}
            backgroundSize="200% auto"
            backgroundClip="text"
            sx={{ WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent', animation: 'tt-pan 7s linear infinite' }}
          >
            Thingtime
          </Box>
          .
        </Heading>
        <Text mt="20px" maxW="640px" fontSize={{ base: '16px', md: '18px' }} lineHeight={1.7} color="var(--tt-text, #5a5a66)">
          Logos, colours and ready-to-post imagery — everything on this page is yours to play with.
          Every logo comes transparent, on light and on dark: grab a ready-made size, or export any cut at
          any resolution with your own padding. Then take a finished picture from the gallery, or build
          your own in the studio.
        </Text>
        <Flex mt="28px" gap="8px" flexWrap="wrap">
          {ANCHORS.map((anchor) => (
            <Box
              key={anchor.href}
              as="a"
              href={anchor.href}
              px="16px"
              height="36px"
              display="inline-flex"
              alignItems="center"
              borderRadius="full"
              bg="var(--tt-surface-alt, #f5f5f7)"
              color="var(--tt-ink, #16161a)"
              fontSize="13.5px"
              fontWeight={600}
              _hover={{ bg: 'var(--tt-ink, #16161a)', color: 'var(--tt-card, #fff)' }}
              transition="all 140ms ease"
            >
              {anchor.label}
            </Box>
          ))}
        </Flex>
      </Inner>

      {/* One section per variant */}
      <Inner>
        {LOGO_SECTIONS.map((variant, index) => (
          <BrandAssetSection
            key={variant.slug}
            variant={variant}
            eyebrow={numbered(index + 1, variant.name)}
            manifest={manifestBySlug.get(variant.slug)}
            surfaces={surfacesBySlug[variant.slug]}
          />
        ))}

        {/* Fun cuts: the same section at gallery density, two to a row. */}
        <Box as="section" id="fun" pt={{ base: '72px', md: '112px' }}>
          <Eyebrow>{numbered(FUN_POSITION, 'Fun cuts')}</Eyebrow>
          <Heading as="h2" fontFamily={HEAD} fontWeight={700} letterSpacing="-0.025em" fontSize="clamp(28px, 3.4vw, 42px)" color="var(--tt-ink, #16161a)" mt="10px">
            Ten ways to play
          </Heading>
          <Text mt="12px" mb={{ base: '28px', md: '40px' }} maxW="620px" fontSize={{ base: '15px', md: '16px' }} lineHeight={1.65} color="var(--tt-text, #5a5a66)">
            Same voxels, ten different moods — rainbow dips, arcade extrusions, glitches and sprinkles. Each one comes
            transparent, on light and on dark, in every size, just like the originals.
          </Text>
          <SimpleGrid columns={{ base: 1, lg: 2 }} spacingX="32px" spacingY={{ base: '48px', md: '64px' }}>
            {FUN_CUTS.map((variant, index) => (
              <BrandAssetSection
                key={variant.slug}
                compact
                variant={variant}
                eyebrow={`Fun · ${String(index + 1).padStart(2, '0')}`}
                manifest={manifestBySlug.get(variant.slug)}
                surfaces={surfacesBySlug[variant.slug]}
              />
            ))}
          </SimpleGrid>
        </Box>

        <BrandPressKit
          items={brandingAssets.presskit as PressKitItem[]}
          imagery={brandingImagery.items as ImageryManifestItem[]}
          eyebrow={numbered(FUN_POSITION + 1, 'Imagery')}
          onRemix={remix}
        />

        <BrandImageryStudio eyebrow={numbered(FUN_POSITION + 2, 'Studio')} scene={studioScene} onChange={setStudioScene} />

        {/* Colours */}
        <Box as="section" id="colours" pt={{ base: '72px', md: '112px' }}>
          <Eyebrow>{numbered(FUN_POSITION + 3, 'Colours')}</Eyebrow>
          <Heading as="h2" fontFamily={HEAD} fontWeight={700} letterSpacing="-0.025em" fontSize="clamp(28px, 3.4vw, 42px)" color="var(--tt-ink, #16161a)" mt="10px">
            The palette
          </Heading>
          <Text mt="12px" mb="28px" maxW="620px" fontSize={{ base: '15px', md: '16px' }} lineHeight={1.65} color="var(--tt-text, #5a5a66)">
            The wordmark’s voxel colours and the five-stop rainbow that runs through the product. Tap a swatch to copy
            its hex.
          </Text>
          {[
            { label: 'Voxels', colours: WORDMARK_SWATCHES },
            { label: 'Rainbow', colours: RAINBOW_PALETTE }
          ].map((group) => (
            <Box key={group.label} mb="22px">
              <Text fontFamily={MONO} fontSize="11px" fontWeight={600} letterSpacing="0.14em" textTransform="uppercase" color="var(--tt-muted, #9a9aa6)" mb="10px">
                {group.label}
              </Text>
              <Flex flexWrap="wrap" columnGap="8px" rowGap="8px">
                {group.colours.map((hex) => (
                  <Flex
                    key={hex}
                    as="button"
                    type="button"
                    onClick={() => copyColour(hex)}
                    alignItems="center"
                    gap="10px"
                    pl="6px"
                    pr="14px"
                    height="44px"
                    borderRadius="full"
                    bg="var(--tt-surface-alt, #f5f5f7)"
                    _hover={{ transform: 'translateY(-1px)', boxShadow: '0 6px 16px -8px rgba(20,20,40,.35)' }}
                    transition="all 140ms ease"
                    aria-label={`Copy ${hex}`}
                  >
                    <Box width="32px" height="32px" borderRadius="full" bg={hex} boxShadow="inset 0 0 0 1px rgba(0,0,0,.06)" />
                    <Text fontFamily={MONO} fontSize="12.5px" color="var(--tt-text, #5a5a66)">
                      {hex}
                    </Text>
                  </Flex>
                ))}
              </Flex>
            </Box>
          ))}
        </Box>

        {/* Usage */}
        <Box as="section" id="usage" pt={{ base: '72px', md: '112px' }} pb={{ base: '80px', md: '128px' }}>
          <Eyebrow>{numbered(FUN_POSITION + 4, 'Usage')}</Eyebrow>
          <Heading as="h2" fontFamily={HEAD} fontWeight={700} letterSpacing="-0.025em" fontSize="clamp(28px, 3.4vw, 42px)" color="var(--tt-ink, #16161a)" mt="10px">
            Make it your own
          </Heading>
          <SimpleGrid columns={{ base: 1, md: 2 }} spacingX="40px" spacingY="20px" mt="24px" maxW="880px">
            {USAGE_IDEAS.map((rule) => (
              <Flex key={rule.text} gap="14px" alignItems="flex-start">
                <Text fontSize="20px" lineHeight="28px" aria-hidden>
                  {rule.emoji}
                </Text>
                <Text fontSize="15.5px" lineHeight={1.65} color="var(--tt-text, #5a5a66)">
                  {rule.text}
                </Text>
              </Flex>
            ))}
          </SimpleGrid>
          <Text mt={{ base: '40px', md: '64px' }} fontSize="14px" color="var(--tt-muted, #9a9aa6)">
            Questions, remix ideas or something you wish was here?{' '}
            <Box as="a" href="/" color="var(--tt-ink, #16161a)" fontWeight={600} _hover={{ opacity: 0.7 }}>
              Come say hi on Thingtime
            </Box>
            {' '}🌈
          </Text>
        </Box>
      </Inner>

      {/* Rainbow bookend */}
      <Box height="6px" width="100%" backgroundImage={RAINBOW_GRADIENT} backgroundSize="200% auto" />
    </Box>
  );
}


// Optional shared preview copy. Route discovery works without this override.
export const socialPreview = {
  "pageTitle": "Brand resources"
} as const;
