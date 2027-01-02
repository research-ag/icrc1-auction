import Prim "mo:prim";

/// Exact amounts for a volume at a price.
///
/// An order price has few decimal digits, but most such prices, like 5.174, are not exact as a
/// `Float`. So `volume * price` can land just above or below a whole number and then be rounded to
/// the wrong side. These functions read the price as the decimal number that it stands for.
/// Therefore, for the same price:
/// - `ceil(a + b) - ceil(b)` is at least `floor(a)` and at most `ceil(a)`
/// - the sum of the floors of all parts is at most the floor of the whole
module {
  /// Accepted relative error of a price and of its product with a volume, 2 ** -49. It covers the
  /// few roundings behind them, and is far below the last digit of a price.
  let TOLERANCE : Float = 0.000_000_000_000_001_776_356_839_400_250_5;

  /// Up to 2 ** 53 a volume is exact as a `Float`.
  let MAX_EXACT_VOLUME : Nat = 9_007_199_254_740_992;

  /// Below 2 ** 48 the error of a product is less than 0.5.
  let MAX_PRODUCT : Float = 281_474_976_710_656.0;

  /// Returns `volume * price` rounded down.
  public func amountFloor(volume : Nat, price : Float) : Nat = amount(volume, price, false);

  /// Returns `volume * price` rounded up.
  public func amountCeil(volume : Nat, price : Float) : Nat = amount(volume, price, true);

  func amount(volume : Nat, price : Float, up : Bool) : Nat {
    // The fast way: a product that is not close to a whole number is rounded to the right side.
    if (volume <= MAX_EXACT_VOLUME) {
      let product = Prim.intToFloat(volume) * price;
      if (product < MAX_PRODUCT) {
        let floor = Prim.floatFloor(product);
        let rest = product - floor;
        let error = product * TOLERANCE;
        if (rest > error and 1.0 - rest > error) {
          let result = Prim.abs(Prim.floatToInt(floor));
          return if up result + 1 else result;
        };
      };
    };
    // The exact way: find the smallest power of ten that makes the price a whole number.
    var scaled = price;
    var divisor = 1;
    var scale = 1.0;
    var n = Prim.floatFloor(scaled + 0.5);
    while (Prim.floatAbs(scaled - n) > scaled * TOLERANCE) {
      scale *= 10.0;
      divisor *= 10;
      scaled := price * scale;
      n := Prim.floatFloor(scaled + 0.5);
    };
    let product = volume * Prim.abs(Prim.floatToInt(n));
    if up (product + (divisor - 1 : Nat)) / divisor else product / divisor;
  };
};
