use std::cell::Cell;

use ic_cdk::call::Call;
use ic_cdk::{init, update};
use serde_bytes::ByteBuf;

pub type VetKeyPublicKey = ByteBuf;

thread_local! {
    // while set, decrypt_vetkey doesn't return: tests use it to keep a caller waiting
    static HOLD: Cell<bool> = const { Cell::new(false) };
}

#[init]
fn init(_key_name_string: String) {
}

#[update]
fn set_hold(hold: bool) {
    HOLD.with(|h| h.set(hold));
}

#[update]
fn noop() {}

#[update]
async fn get_ibe_public_key() -> VetKeyPublicKey {
    VetKeyPublicKey::from(Vec::<u8>::new())
}

#[update]
async fn decrypt_vetkey(identity: Vec<u8>) -> Vec<u8> {
    while HOLD.with(|h| h.get()) {
        // unbounded: a bounded wait would time out when a test moves the time forward
        let _ = Call::unbounded_wait(ic_cdk::api::canister_self(), "noop").await;
    }
    identity
}

#[update]
async fn decrypt_ciphertext(_ibe_decryption_key: Vec<u8>, ciphertexts: Vec<Vec<u8>>) -> Vec<Option<Vec<u8>>> {
    ciphertexts.into_iter().map(|c| Some(c)).collect()
}

#[update]
async fn encrypted_symmetric_key_for_user(transport_public_key: Vec<u8>) -> Vec<u8> {
    transport_public_key
}

ic_cdk::export_candid!();
