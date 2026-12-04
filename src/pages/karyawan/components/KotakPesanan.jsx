import Button from "../../../components/shared/Button.jsx";

const rupiah = (amount) => `Rp${Math.round(Number(amount) || 0).toLocaleString("id-ID")}`;

export default function KotakPesanan({ items = [], total = 0, onPay, onIncrease, onDecrease }) {
  return (
    <aside className="card cart" data-testid="cart-panel">
      <h2>Pesanan</h2>
      <p id="cartCount" data-testid="cart-count">{items.length} menu dipilih</p>
      <div className="cart__list" id="cartList"><DaftarItemPesanan items={items} onIncrease={onIncrease} onDecrease={onDecrease} /></div>
      <div className="cart__total"><span>Total menu</span><b id="cartTotal" data-testid="cart-total">{rupiah(total)}</b></div>
      <Button className="pay-btn" id="payBtn" type="button" onClick={onPay} data-testid="checkout-button" disabled={!items.length}>
        Lanjut ke Pembayaran
        <svg className="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h15M13 6l6 6-6 6" /></svg>
      </Button>
    </aside>
  );
}

export function DaftarItemPesanan({ items = [], onIncrease, onDecrease }) {
  if (!items.length) return <div className="cart__empty">Belum ada menu dipilih.</div>;

  return items.map((item) => (
    <div className="ci" key={item.id} data-testid={`cart-item-${item.id}`}>
      <div className="ci__thumb">{item.photo ? <img src={item.photo} alt="" /> : item.img ? <span dangerouslySetInnerHTML={{ __html: item.img }} /> : <span>{item.icon || "🍽️"}</span>}</div>
      <div className="ci__info"><b>{item.name}</b><small>{item.short}</small><span className="price">{rupiah(item.price * item.qty)}</span></div>
      <div className="qty">
        <Button type="button" data-dec={item.id} onClick={() => onDecrease?.(item.id)} aria-label={`Kurangi ${item.name}`} data-testid={`cart-dec-${item.id}`}>−</Button>
        <span>{item.qty}</span>
        <Button type="button" data-inc={item.id} onClick={() => onIncrease?.(item.id)} aria-label={`Tambah ${item.name}`} data-testid={`cart-inc-${item.id}`}>+</Button>
      </div>
    </div>
  ));
}
