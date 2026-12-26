import microcopy from "../data/MSQ_UI_Microcopy_and_Hints.json";
export interface LandingChooserProps {
  onStartQuest?: (tierKey: string, pathId: string) => void;
  onFreeExplore?: (tierKey: string) => void;
}
// Landing chooser: exactly four tier cards (Cowan K = 4), all text from
// the committed microcopy landing_chooser block. Each card offers the
// guided 6-Beat Quest for its tier and Open Free Explore.
const TIER_KEYS: string[] = ["grade_12", "year_2", "year_4", "phd"];
export function LandingChooser(props: LandingChooserProps) {
  const landing: any = (microcopy as any).landing_chooser;
  return (
    <section data-testid="msq-landing" className="msq-landing">
      <h1>{landing.headline}</h1>
      <p>{landing.subheadline}</p>
      <div className="msq-landing-cards">
        {TIER_KEYS.map((key) => {
          const tier = landing.tiers[key];
          return (
            <article key={key} data-testid={"landing-tier-" + key} className="msq-landing-card">
              <h2>{tier.title}</h2>
              <p>{tier.hook}</p>
              <p>{tier.scope_badge}</p>
              {key !== "grade_12" ? <p data-testid="landing-slice2-badge">Slice 2 Preview</p> : null}
              <button data-testid="landing-start-quest" onClick={() => props.onStartQuest && props.onStartQuest(key, tier.start_quest)}>{landing.actions.guided}</button>
              <button data-testid="landing-free-explore" onClick={() => props.onFreeExplore && props.onFreeExplore(key)}>{landing.actions.free_explore}</button>
            </article>
          );
        })}
      </div>
    </section>
  );
}
export default LandingChooser;
