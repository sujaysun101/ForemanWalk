terraform {
  required_version = ">= 1.6.0"
  required_providers {
    docker = {
      source  = "kreuzwerker/docker"
      version = "~> 3.0"
    }
  }
}

variable "api_port" {
  type    = number
  default = 8081
}

resource "docker_network" "plumb" {
  name = "plumb-net"
}

output "api_endpoint" {
  value = "http://127.0.0.1:${var.api_port}"
}
