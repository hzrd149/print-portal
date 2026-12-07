import { useEffect } from 'react';
import { ArrowRightIcon, ServerIcon } from 'lucide-react';
import { Navigate, useLocation } from 'react-router';
import { LinkButton } from '@/components/app/LinkButton';
import { LogoMark } from '@/components/brand/Logo';
import { BuildSection } from '@/components/landing/BuildSection';
import { ClientsSection } from '@/components/landing/ClientsSection';
import { FaqSection } from '@/components/landing/FaqSection';
import { FeatureGrid } from '@/components/landing/FeatureGrid';
import { GatewaySection } from '@/components/landing/GatewaySection';
import { Hero } from '@/components/landing/Hero';
import { HowItWorks } from '@/components/landing/HowItWorks';
import { PrivacySection } from '@/components/landing/PrivacySection';
import { SelfHostSection } from '@/components/landing/SelfHostSection';

export const LANDING_TITLE = 'Print Portal: print to your own printer, privately';

/** Scroll to the section named by the URL hash, also when arriving from another page. */
function useHashScroll() {
  const { hash, key } = useLocation();
  useEffect(() => {
    const id = decodeURIComponent(hash.replace(/^#/, ''));
    if (!id) return;
    const target = document.getElementById(id);
    if (!target) return;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    target.scrollIntoView?.({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
  }, [hash, key]);
}

/** The public front page: what Print Portal is, why it is private, how to run it and where else to use it. */
export function LandingPage() {
  const { search } = useLocation();
  useEffect(() => {
    document.title = LANDING_TITLE;
  }, []);
  useHashScroll();
  // The VR portal used to live at the site root and took ?server=<nprofile>; old shared links go to /vr.
  if (new URLSearchParams(search).has('server')) return <Navigate to={{ pathname: '/vr', search }} replace />;

  return (
    <div className="landing">
      <Hero />
      <PrivacySection />
      <HowItWorks />
      <FeatureGrid />
      <SelfHostSection />
      <ClientsSection />
      <GatewaySection />
      <BuildSection />
      <FaqSection />
      <section aria-labelledby="start-title" className="px-4 py-16 md:py-24">
        <div className="paper relative mx-auto flex max-w-4xl flex-col items-center overflow-hidden px-6 py-12 text-center md:py-16">
          <div aria-hidden className="absolute -top-16 -left-10 size-48 rounded-full bg-cyan/15 blur-2xl" />
          <div aria-hidden className="absolute -right-10 -bottom-16 size-48 rounded-full bg-magenta/15 blur-2xl" />
          <LogoMark className="relative size-14" />
          <h2 id="start-title" className="relative mt-5 text-3xl font-semibold text-balance md:text-4xl">
            Ready when your printer is
          </h2>
          <p className="relative mt-3 max-w-xl text-lg text-muted-foreground">
            Open the app to print on a server you were invited to, or set up your own in a few minutes.
          </p>
          <div className="relative mt-7 flex w-full flex-col justify-center gap-3 sm:w-auto sm:flex-row">
            <LinkButton size="lg" to="/app" className="h-11 px-5 text-base">
              Open the app
              <ArrowRightIcon />
            </LinkButton>
            <LinkButton size="lg" variant="outline" to={{ hash: '#self-host' }} className="h-11 px-5 text-base">
              <ServerIcon />
              Run a server
            </LinkButton>
          </div>
        </div>
      </section>
    </div>
  );
}
