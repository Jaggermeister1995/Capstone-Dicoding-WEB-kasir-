export function availableProductStock(product, products) {
  if (product.type !== "paket") return Math.max(0, Number(product.stock) || 0);
  const composition = Array.isArray(product.composition) ? product.composition : [];
  if (!composition.length) return 0;
  return Math.min(...composition.map((component) => {
    const source = products.find((item) => String(item.id) === String(component.product_id));
    const quantity = Number(component.quantity);
    return source?.type === "satuan" && quantity > 0 ? Math.floor((Number(source.stock) || 0) / quantity) : 0;
  }));
}
