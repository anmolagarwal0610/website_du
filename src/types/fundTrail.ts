export interface FundTrailConnectedOwner {
  id: string;
  statementName: string;
  ownerName: string;
}

export interface FundTrailNodeClickPayload {
  nodeId: string;
  entityName: string;
  nodeType: "beneficiary" | "extra";
  connectedOwnerCount: number;
  connectedOwners: FundTrailConnectedOwner[];
}