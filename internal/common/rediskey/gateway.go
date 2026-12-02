package rediskey

import "github.com/google/uuid"

const GatewayTimeLayout = "2006-01-02T15:04:05.000Z07:00"

func GatewayUsers(gatewayID uuid.UUID) string {
	return "gateway_users:" + gatewayID.String()
}

func GatewayTime(gatewayID uuid.UUID) string {
	return "gateway_time:" + gatewayID.String()
}

func GatewayMaintainer() string {
	return "gateway_maintainer"
}

func GatewaysAll() string {
	return "gateways"
}
