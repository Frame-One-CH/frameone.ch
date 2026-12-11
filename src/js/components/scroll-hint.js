import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';

gsap.registerPlugin(ScrollTrigger);

(() => {
  const scrollHint = document.querySelector('.js-scroll-hint');

  const rotateTween = gsap.to(scrollHint, {
    rotate: 360,
    duration: 20,
    repeat: -1,
    ease: 'linear',
  });

  document.addEventListener(
    'intro:complete',
    () => {
      if (document.documentElement.scrollTop === 0) {
        gsap.to(scrollHint, {
          autoAlpha: 1,
          duration: 1,
          overwrite: 'auto',
        });
      }
    },
    { once: true },
  );

  // A tap fires mouseenter too, which would leave the hint stuck enlarged.
  if (window.matchMedia('(hover: hover) and (pointer: fine)').matches) {
    scrollHint.addEventListener('mouseenter', () => {
      gsap.to(scrollHint, {
        scale: 1.1,
        duration: 0.3,
        ease: 'power3.out',
      });
    });

    scrollHint.addEventListener('mouseleave', () => {
      gsap.to(scrollHint, {
        scale: 1,
        duration: 0.3,
        ease: 'power3.out',
      });
    });
  }

  let hidden = false;

  ScrollTrigger.create({
    onUpdate: (self) => {
      if (self.progress > 0) {
        if (hidden) return;
        hidden = true;

        gsap.to(scrollHint, {
          autoAlpha: 0,
          overwrite: 'auto',
          onComplete: () => rotateTween.pause(),
        });
      } else {
        if (!hidden) return;
        hidden = false;

        rotateTween.play();
        gsap.to(scrollHint, { autoAlpha: 1, duration: 1, overwrite: 'auto' });
      }
    },
  });
})();
