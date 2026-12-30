import { Box, Table } from '@mui/joy';

import {
  AuctionQueryResponse,
  useAuctionQuery,
  useDepositHistory,
  useQuoteLedger,
  useTokenInfoMap,
} from '@fe/integration';
import InfoItem from '../../root/info-item';
import { Principal } from '@icp-sdk/core/principal';
import { displayWithDecimals, subaccountToText } from '@fe/utils';

type DepositHistoryKind = AuctionQueryResponse['deposit_history'][number][1];

const DepositHistoryTable = () => {
  const { data: auctionQuery } = useAuctionQuery();
  const { data: data } = useDepositHistory(auctionQuery);

  const { data: quoteLedger } = useQuoteLedger();
  const { data: symbols } = useTokenInfoMap();
  const getInfo = (ledger: Principal): { symbol: string; decimals: number } => {
    const mapItem = (symbols || []).find(([p, s]) => p.toText() == ledger.toText());
    return mapItem ? mapItem[1] : { symbol: '-', decimals: 0 };
  };

  const getDestinationLabel = (kind: DepositHistoryKind): string => {
    if (kind.__kind__ !== 'withdrawal' || !kind.withdrawal) {
      return '-';
    }
    const destination = kind.withdrawal;
    switch (destination.__kind__) {
      case 'icrc1Address': {
        const [owner, subaccount] = destination.icrc1Address;
        return 'ICRC1 account: ' + owner.toText() + (subaccount ? ', ' + subaccountToText(subaccount) : '');
      }
      case 'btcDirect':
        return 'BTC address: ' + destination.btcDirect;
      case 'cyclesDirect':
        return 'Canister: ' + destination.cyclesDirect.toText();
    }
  };

  return (
    <Box sx={{ width: '100%', overflow: 'auto' }}>
      <Table>
        <colgroup>
          <col style={{ width: '290px' }} />
          <col style={{ width: '160px' }} />
          <col style={{ width: '150px' }} />
          <col style={{ width: '300px' }} />
        </colgroup>
        <thead>
          <tr>
            <th>Timestamp</th>
            <th>Token symbol</th>
            <th>Volume</th>
            <th>Destination</th>
          </tr>
        </thead>
        <tbody>
          {(data ?? []).map(([ts, kind, ledger, volume]) => {
            const isWithdrawal = kind.__kind__ === 'withdrawal';
            return (
              <tr key={String(ts)}>
                <td>{String(new Date(Number(ts) / 1_000_000))}</td>
                <td>
                  <InfoItem content={getInfo(ledger).symbol} withCopy={true} />
                </td>
                <td style={{ color: isWithdrawal ? 'red' : 'green' }}>
                  {(isWithdrawal ? '-' : '+') + displayWithDecimals(volume, getInfo(ledger).decimals)}
                </td>
                <td>{getDestinationLabel(kind)}</td>
              </tr>
            );
          })}
        </tbody>
      </Table>
    </Box>
  );
};

export default DepositHistoryTable;
