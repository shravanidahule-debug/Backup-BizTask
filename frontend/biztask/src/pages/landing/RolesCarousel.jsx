import { useCallback, useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { ChevronLeft, ChevronRight, LayoutGrid, Layers, Pause, Play } from 'lucide-react';
import { ROLES } from '../../data/biztaskData';

function RoleIcon({ id, sizeClass = 'h-5 w-5' }) {
  switch (id) {
    case 'super-admin':
      return (
        <svg viewBox="0 0 24 24" className={`${sizeClass} fill-none stroke-ink stroke-[1.8]`}>
          <path d="M12 3l8 4v5c0 5-3.5 8-8 9-4.5-1-8-4-8-9V7z" />
        </svg>
      );
    case 'admin':
      return (
        <svg viewBox="0 0 24 24" className={`${sizeClass} fill-none stroke-ink stroke-[1.8]`}>
          <rect x="4" y="4" width="7" height="7" rx="1.5" />
          <rect x="13" y="4" width="7" height="7" rx="1.5" />
          <rect x="4" y="13" width="7" height="7" rx="1.5" />
          <rect x="13" y="13" width="7" height="7" rx="1.5" />
        </svg>
      );
    case 'team-lead':
      return (
        <svg viewBox="0 0 24 24" className={`${sizeClass} fill-none stroke-ink stroke-[1.8]`}>
          <circle cx="9" cy="8" r="3.5" />
          <path d="M2.5 20c.8-3.5 3.3-5.5 6.5-5.5s5.7 2 6.5 5.5M16 4.5a3.5 3.5 0 0 1 0 7M18 14.8c1.8.7 3 2.6 3.5 5.2" />
        </svg>
      );
    case 'employee':
      return (
        <svg viewBox="0 0 24 24" className={`${sizeClass} fill-none stroke-ink stroke-[1.8]`}>
          <path d="M5 12.5l4.5 4.5L19 7" />
        </svg>
      );
    case 'client':
    default:
      return (
        <svg viewBox="0 0 24 24" className={`${sizeClass} fill-none stroke-ink stroke-[1.8]`}>
          <path d="M4 5h16v11H9l-5 4z" />
        </svg>
      );
  }
}

function getCircularOffset(index, activeIndex, total) {
  const half = Math.floor(total / 2);
  return ((index - activeIndex + total + half) % total) - half;
}

export default function RolesCarousel() {
  const [active, setActive] = useState(0);
  const [viewMode, setViewMode] = useState('carousel');
  const [autoPlay, setAutoPlay] = useState(true);
  const [isDragging, setIsDragging] = useState(false);
  const [spread, setSpread] = useState(290);

  useEffect(() => {
    const updateSpread = () => {
      if (window.innerWidth < 640) setSpread(150);
      else if (window.innerWidth < 960) setSpread(220);
      else setSpread(290);
    };
    updateSpread();
    window.addEventListener('resize', updateSpread);
    return () => window.removeEventListener('resize', updateSpread);
  }, []);

  const goNext = useCallback(() => {
    setActive((prev) => (prev + 1) % ROLES.length);
  }, []);

  const goPrev = useCallback(() => {
    setActive((prev) => (prev - 1 + ROLES.length) % ROLES.length);
  }, []);

  useEffect(() => {
    if (viewMode !== 'carousel' || !autoPlay || isDragging) return undefined;
    const timer = setInterval(goNext, 2600);
    return () => clearInterval(timer);
  }, [viewMode, autoPlay, isDragging, goNext]);

  const handleKeyDown = (e) => {
    if (viewMode !== 'carousel') return;
    if (e.key === 'ArrowRight') goNext();
    if (e.key === 'ArrowLeft') goPrev();
  };

  return (
    <section
      id="roles"
      className="overflow-hidden py-20 md:py-[120px] outline-none"
      onKeyDown={handleKeyDown}
      tabIndex={0}
    >
      <div className="mx-auto max-w-[1200px] px-6">
        <motion.div
          className="mx-auto mb-10 max-w-[720px] text-center"
          initial={{ opacity: 0, y: 24 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.25 }}
          transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
        >
          <p className="mb-4 font-body text-[13px] font-semibold tracking-[0.16em] text-muted uppercase">
            Five roles in one platform
          </p>
          <h2 className="mt-5 mb-4 font-display text-[clamp(32px,4vw,48px)] font-bold leading-[1.1] tracking-[-0.02em] text-ink">
            Five Connected Experiences in One Platform.
          </h2>
          <p className="text-[17px] text-muted">
            Every role has a dedicated space to manage responsibilities, collaborate effectively and
            stay connected to the bigger picture.
          </p>
        </motion.div>

        <div className="mb-8 flex flex-wrap items-center justify-center gap-4 md:justify-between">
          <div
            className="flex flex-wrap justify-center gap-2"
            role="tablist"
            aria-label="Select role experience"
          >
            {ROLES.map((role, idx) => {
              const isSelected = active === idx;
              return (
                <button
                  key={role.id}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  className={`relative rounded-full border px-4 py-2 font-body text-[13px] font-semibold transition-colors ${
                    isSelected
                      ? 'border-ink bg-white text-ink'
                      : 'border-line bg-white text-muted hover:border-[#C8C4C2] hover:text-ink'
                  }`}
                  onClick={() => setActive(idx)}
                >
                  {isSelected && (
                    <motion.div
                      layoutId="activeRoleTab"
                      className="absolute inset-0 z-0 rounded-full bg-accent"
                      transition={{ type: 'spring', stiffness: 360, damping: 30 }}
                    />
                  )}
                  <span className="relative z-10">{role.title}</span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2.5">
            {viewMode === 'carousel' && (
              <>
                <button
                  type="button"
                  className="grid h-10 w-10 place-items-center rounded-[8px] border border-line bg-white transition-all hover:-translate-y-0.5 hover:border-ink hover:bg-ink hover:text-white"
                  aria-label="Previous role"
                  onClick={goPrev}
                >
                  <ChevronLeft size={18} />
                </button>
                <button
                  type="button"
                  className="grid h-10 w-10 place-items-center rounded-[8px] border border-line bg-white transition-all hover:-translate-y-0.5 hover:border-ink hover:bg-ink hover:text-white"
                  aria-label="Next role"
                  onClick={goNext}
                >
                  <ChevronRight size={18} />
                </button>
                <button
                  type="button"
                  className="grid h-10 w-10 place-items-center rounded-[8px] border border-line bg-white transition-all hover:-translate-y-0.5 hover:border-ink hover:bg-ink hover:text-white"
                  aria-label={autoPlay ? 'Pause autoplay' : 'Start autoplay'}
                  title={autoPlay ? 'Pause autoplay' : 'Resume autoplay'}
                  onClick={() => setAutoPlay((v) => !v)}
                >
                  {autoPlay ? <Pause size={15} /> : <Play size={15} />}
                </button>
              </>
            )}

            <button
              type="button"
              className="inline-flex items-center gap-1.5 rounded-[8px] border border-line bg-white px-3.5 py-2 font-body text-[12px] font-semibold text-muted transition-all hover:border-ink hover:text-ink"
              aria-pressed={viewMode === 'grid'}
              onClick={() => setViewMode((m) => (m === 'carousel' ? 'grid' : 'carousel'))}
            >
              {viewMode === 'carousel' ? (
                <>
                  <LayoutGrid size={14} /> Grid view
                </>
              ) : (
                <>
                  <Layers size={14} /> Carousel view
                </>
              )}
            </button>
          </div>
        </div>

        {viewMode === 'carousel' ? (
          <motion.div
            key="carousel-view"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.3 }}
          >
            <div
              className="relative flex h-[360px] touch-pan-y items-center justify-center"
              style={{ perspective: 1200 }}
            >
              {ROLES.map((role, idx) => {
                const offset = getCircularOffset(idx, active, ROLES.length);
                const absOffset = Math.abs(offset);
                const isCenter = offset === 0;

                const xPos =
                  absOffset === 0
                    ? 0
                    : absOffset === 1
                      ? offset * spread
                      : offset * (spread * 0.86);

                const scale = absOffset === 0 ? 1 : absOffset === 1 ? 0.88 : 0.75;
                const opacity = absOffset === 0 ? 1 : absOffset === 1 ? 0.82 : 0.42;
                const rotateY = offset * -11;
                const zIndex = 10 - absOffset * 3;

                return (
                  <motion.article
                    key={role.id}
                    className={`absolute flex min-h-[310px] w-[min(400px,84vw)] cursor-grab select-none flex-col justify-between rounded-[20px] border bg-white px-7 py-[30px] active:cursor-grabbing ${
                      isCenter
                        ? 'border-[#D6D3D1] shadow-[0_26px_60px_rgba(41,41,41,0.12)]'
                        : 'border-line shadow-[0_12px_32px_rgba(41,41,41,0.06)]'
                    }`}
                    style={{ zIndex }}
                    animate={{
                      x: xPos,
                      scale,
                      opacity,
                      rotateY,
                    }}
                    transition={{
                      type: 'spring',
                      stiffness: 240,
                      damping: 25,
                    }}
                    drag={isCenter ? 'x' : false}
                    dragConstraints={{ left: 0, right: 0 }}
                    dragElastic={0.22}
                    onDragStart={() => setIsDragging(true)}
                    onDragEnd={(_, info) => {
                      setIsDragging(false);
                      if (info.offset.x < -50 || info.velocity.x < -300) {
                        goNext();
                      } else if (info.offset.x > 50 || info.velocity.x > 300) {
                        goPrev();
                      }
                    }}
                    onClick={() => {
                      if (!isCenter) setActive(idx);
                    }}
                    whileHover={isCenter ? { y: -4 } : { scale: scale + 0.03 }}
                  >
                    <div>
                      <div
                        className="mb-5 grid h-12 w-12 place-items-center rounded-[14px]"
                        style={{ background: role.bg }}
                      >
                        <RoleIcon id={role.id} sizeClass="h-[22px] w-[22px]" />
                      </div>
                      <h3 className="mb-2.5 font-display text-[21px] font-bold text-ink">
                        {role.title}
                      </h3>
                      <p className="text-[14.5px] leading-[1.65] text-muted">
                        {role.description}
                      </p>
                    </div>

                    <div className="mt-5 flex flex-wrap gap-2 border-t border-line pt-4">
                      {role.highlights.map((chip) => (
                        <span
                          key={chip}
                          className="rounded-full border border-line bg-bg px-2.5 py-1 text-[11.5px] font-semibold text-ink"
                        >
                          {chip}
                        </span>
                      ))}
                    </div>
                  </motion.article>
                );
              })}
            </div>

            <div className="mt-6 flex items-center justify-center gap-2" aria-label="Carousel pagination">
              {ROLES.map((role, idx) => (
                <button
                  key={role.id}
                  type="button"
                  aria-label={`Focus ${role.title}`}
                  className={`h-2 rounded-full transition-all duration-200 ${
                    active === idx ? 'w-7 bg-ink' : 'w-2 bg-[#D6D3D1]'
                  }`}
                  onClick={() => setActive(idx)}
                />
              ))}
            </div>
          </motion.div>
        ) : (
          <motion.div
            key="grid-view"
            className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.3 }}
          >
            {ROLES.map((role, idx) => {
              const isSelected = active === idx;
              return (
                <motion.article
                  key={role.id}
                  className={`flex cursor-pointer flex-col justify-between rounded-[16px] border bg-white px-[22px] py-[26px] transition-all hover:-translate-y-1 hover:border-[#D6D3D1] hover:shadow-[0_16px_40px_rgba(41,41,41,0.08)] ${
                    isSelected
                      ? 'border-ink shadow-[0_12px_32px_rgba(41,41,41,0.08)]'
                      : 'border-line'
                  }`}
                  initial={{ opacity: 0, y: 14 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: idx * 0.04, duration: 0.3 }}
                  whileHover={{ y: -4 }}
                  onClick={() => setActive(idx)}
                >
                  <div>
                    <div
                      className="mb-6 grid h-11 w-11 place-items-center rounded-[12px]"
                      style={{ background: role.bg }}
                    >
                      <RoleIcon id={role.id} />
                    </div>
                    <h3 className="mb-2.5 font-display text-[17px] font-bold text-ink">
                      {role.title}
                    </h3>
                    <p className="text-[14px] leading-[1.6] text-muted">{role.description}</p>
                  </div>

                  <div className="mt-5 flex flex-wrap gap-2 border-t border-line pt-4">
                    {role.highlights.map((chip) => (
                      <span
                        key={chip}
                        className="rounded-full border border-line bg-bg px-2.5 py-1 text-[11.5px] font-semibold text-ink"
                      >
                        {chip}
                      </span>
                    ))}
                  </div>
                </motion.article>
              );
            })}
          </motion.div>
        )}
      </div>
    </section>
  );
}
