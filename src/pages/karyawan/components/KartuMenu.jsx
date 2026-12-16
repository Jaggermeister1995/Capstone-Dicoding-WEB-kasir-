import Button from "../../../components/shared/Button.jsx";

const rupiah = (amount) => `Rp${Math.round(Number(amount) || 0).toLocaleString("id-ID")}`;

export default function KartuMenu({ menu, onAdd }) {
  const image = menu.photo
    ? <img src={menu.photo} alt={menu.name} />
    : menu.img
      ? <span dangerouslySetInnerHTML={{ __html: menu.img }} />
      : <span>{menu.icon || "🍽️"}</span>;

  return (
    <article className={`card item${menu.frozen ? " item--frozen" : ""}`} data-testid={`menu-item-${menu.id}`}>
      <div className="thumb">{image}{menu.frozen && <span className="menu-frozen-label">Menu dibekukan</span>}</div>
      <h3>{menu.name}</h3>
      <p>{menu.desc}</p>
      <div className="item__foot">
        <span><span className="price">{rupiah(menu.price)}</span><small className="menu-stock">Stok {menu.stock} {menu.stockUnit}</small></span>
        <Button className="add" type="button" data-add={menu.id} onClick={() => onAdd?.(menu.id)} disabled={menu.frozen || menu.stock < 1} aria-label={menu.frozen ? `${menu.name} sedang dibekukan` : menu.stock < 1 ? `${menu.name} stok habis` : `Tambah ${menu.name}`} data-testid={`add-${menu.id}-button`}>
          <svg className="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
        </Button>
      </div>
    </article>
  );
}

export function DaftarKartuMenu({ menus, onAdd }) {
  return menus.length
    ? menus.map((menu) => <KartuMenu key={menu.id} menu={menu} onAdd={onAdd} />)
    : <div className="empty">Menu tidak ditemukan.</div>;
}
