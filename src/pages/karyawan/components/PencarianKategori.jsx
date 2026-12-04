import Button from "../../../components/shared/Button.jsx";

const slug = (value) => String(value).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

export function BilahPencarian({ id = "searchInput", placeholder = "Cari nama menu...", value, onChange, onClear, filterId = "clearSearch", filterLabel = "Filter", showFilter = true, testId = "menu-search-input", className = "search", as: Wrapper = "div", inputType = "text" }) {
  return (
    <Wrapper className={className}>
      <svg className="i" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5" /><path d="M16 16l4 4" /></svg>
      <input id={id} type={inputType} placeholder={placeholder} aria-label={placeholder} data-testid={testId} defaultValue={onChange ? undefined : value} value={onChange ? value : undefined} onChange={onChange} />
      {showFilter && <Button className="filter-btn" id={filterId} type="button" aria-label={filterLabel} onClick={onClear} data-testid="menu-filter-button"><svg className="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h14M7 12h10M9 17h6" /></svg></Button>}
    </Wrapper>
  );
}

export function FilterKategori({ categories = ["Semua", "Makanan", "Minuman", "Tambahan"], selected = "Semua", onChange, heading = "Kategori", count, countId = "menuCount", countTestId = "menu-count", containerId = "chips", testIdPrefix = "chip", layout = "chips", filterAttribute = "data-cat", className = "chips" }) {
  const buttons = categories.map((category) => <Button key={category} className={`${layout === "inline" ? "" : "chip"} ${category === selected ? "active" : ""}`.trim()} type="button" {...{ [filterAttribute]: category }} data-testid={`${testIdPrefix}-${slug(category)}`} onClick={onChange ? () => onChange(category) : undefined}>{category}</Button>);

  if (layout === "inline") {
    return <div className={className} id={containerId}><span>{heading}</span>{buttons}</div>;
  }

  return (
    <>
      {heading && <div className="cat-head"><b>{heading}</b>{count !== undefined && <span id={countId} data-testid={countTestId}>{count}</span>}</div>}
      <div className={className} id={containerId}>
        {buttons}
      </div>
    </>
  );
}

export default function PencarianKategori({ search = {}, category = { count: "8 menu tersedia" } }) {
  return <><BilahPencarian {...search} /><FilterKategori {...category} /></>;
}
