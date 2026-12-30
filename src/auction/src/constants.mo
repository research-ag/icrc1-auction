module {
  public let LOYALTY_REWARD = {
    WALLET_OPERATION = 10;
    ORDER_MODIFICATION = 1;
    ORDER_EXECUTION = 10;
    ORDER_VOLUME_DIVISOR = 100_000;
  };

  // how much quote tokens should be locked on user when they place a dark (encrypted) order book
  public let DARK_ORDER_BOOK_LOCK_AMOUNT = 1_000_000;

  // limits that keep decrypting and processing dark order books within a session's instruction limit
  // max size in bytes of each of the two encrypted parts of a dark order book
  public let MAX_DARK_ORDER_BOOK_SIZE = 16_384;
  // max orders in one dark order book, a book with more is skipped
  public let MAX_DARK_ORDERS_PER_BOOK = 100;
  // max characters of a volume or price in a dark order, a book with a longer one is skipped
  public let MAX_DARK_ORDER_NUMBER_LENGTH = 40;
};
