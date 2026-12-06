/**
 * Qurilmada jismoniy klaviatura (va sichqoncha) bormi — kompyuter.
 * Telefon/planshetda (sensor) maydonga avtomatik fokus berilmaydi: aks holda oyna ochilishi bilan
 * ekran klaviaturasi chiqib, oynani yopib qo'yadi (masalan, to'lov summasi allaqachon yozilgan bo'lsa ham).
 */
export function hasKeyboard(): boolean {
  // Sichqoncha bor VA ekran telefon kengligidan katta (telefon hech qachon — hatto stilus bilan ham)
  try { return window.matchMedia('(hover: hover) and (pointer: fine) and (min-width: 768px)').matches; } catch { return true; }
}
