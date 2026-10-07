import { tabBarClass } from "@/components/ui/tabs";
export function SettingsSkeleton() {
  return (
    <div
      className="settings-skeleton account-settings-page social-skeleton"
      aria-busy="true"
      // Same reason as the home placeholder: a div may not carry a name, so
      // this one was being thrown away unread, in the wrong language.
      aria-hidden
    >
      <nav
        aria-hidden
        className={tabBarClass({
          className:
            "mb-5.5 min-w-0 gap-2 overflow-hidden pt-1 pb-2.5 sm:flex-wrap sm:items-stretch",
        })}
      >
        {Array.from({ length: 10 }, (_, index) => (
          <span
            className="skeleton-block h-9.5 flex-[0_0_88px] rounded-7 nth-2:basis-19 nth-6:basis-19"
            key={index}
          />
        ))}
      </nav>
      <section>
        <span className="skeleton-block" />
        <div>
          <span className="skeleton-block" />
          <span className="skeleton-block" />
          <span className="skeleton-block" />
        </div>
      </section>
      <div className="settings-skeleton-cards">
        {Array.from({ length: 3 }, (_, index) => (
          <article key={index}>
            <span className="skeleton-block" />
            <span className="skeleton-block" />
            <span className="skeleton-block" />
            <span className="skeleton-block" />
          </article>
        ))}
      </div>
    </div>
  );
}
